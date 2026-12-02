// Edge Function: admin-users — the family admin manages accounts from the app's Settings.
//
// The only place that uses Supabase's secret key: it is injected by Supabase into this function's
// environment (SUPABASE_SECRET_KEYS / SUPABASE_SERVICE_ROLE_KEY) and is never in the app or repo.
// Every request must carry a signed-in user's token; that user must be an admin of a household,
// and every target must be a member of the same household. App owners (public.app_owners, 0025)
// may also act on another family's people and on whole families (list, create, delete); those
// actions are written to owner_log as well. Passwords are never logged or returned.
// Two-step login: admins require it or turn it off (set_mfa: off also deletes the person's codes); any member may
// lock their own on after setting it up (mfa_lock_self). The requirement lives in app_metadata.mfa_required, which
// only this function can write.
//
// Deployed with verify_jwt = false: the token is checked here with auth.getUser (works with both
// the legacy JWT secret and the new signing keys).
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  allowedOrigin,
  blocked,
  confirmsName,
  isFamilyAction,
  isSelfAction,
  mfaStatus,
  needsCodeFirst,
  parseAction,
  scope,
  tokenAal,
  type FamilyAction,
  type MemberAction,
} from './rules.ts'

const url = Deno.env.get('SUPABASE_URL')!
const secretKey =
  (JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>)['default'] ??
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })

const MAX_BODY = 10_000
const LAST_ADMIN = /keep an admin|last_admin/i
const KEEP_ADMIN = 'Familien skal have mindst én administrator.'
const NO_AUDIT = 'Kunne ikke logge handlingen, så den blev ikke udført. Prøv igen.'
const BUCKET = 'receipt-photos'
const BAN = '876000h'

type Json = Record<string, unknown>
type Out = { body: Json; status: number }
const ok = (body: Json = { ok: true }): Out => ({ body, status: 200 })
const fail = (error: string, status: number): Out => ({ body: { error }, status })

function reply(body: unknown, status: number, origin: string | null) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin' }
  if (origin) {
    headers['access-control-allow-origin'] = origin
    headers['access-control-allow-headers'] = 'authorization, apikey, content-type, x-client-info'
    headers['access-control-allow-methods'] = 'POST, OPTIONS'
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers })
}

// --- Logs: written before the change (no entry, no change); marked "<action>_failed" if the change fails. ---------

async function insertLog(table: 'admin_log' | 'owner_log', row: Json): Promise<number | null> {
  const { data, error } = await admin.from(table).insert(row).select('id').single()
  if (error) {
    console.error(`${table} insert failed`, error.message)
    return null
  }
  return data.id as number
}
async function updateLog(table: 'admin_log' | 'owner_log', id: number, patch: Json) {
  const { error } = await admin.from(table).update(patch).eq('id', id)
  if (error) console.error(`${table} update failed`, error.message)
}

/** One action's log entries: the family's admin_log, plus owner_log when the owner acts on another family. */
interface Audit {
  failed(): Promise<void>
  target(id: string): Promise<void>
}
async function audit(
  actor: string,
  household: string,
  crossFamily: boolean,
  action: string,
  target: string | null,
  detail: string | null,
): Promise<Audit | null> {
  const ownerEntry = crossFamily ? await insertLog('owner_log', { actor, action, household_id: household, target, detail }) : null
  if (crossFamily && ownerEntry === null) return null
  const entry = await insertLog('admin_log', { household_id: household, actor, action, target, detail })
  if (entry === null) {
    if (ownerEntry !== null) await updateLog('owner_log', ownerEntry, { action: `${action}_failed` })
    return null
  }
  return {
    async failed() {
      await updateLog('admin_log', entry, { action: `${action}_failed` })
      if (ownerEntry !== null) await updateLog('owner_log', ownerEntry, { action: `${action}_failed` })
    },
    async target(id: string) {
      await updateLog('admin_log', entry, { target: id })
      if (ownerEntry !== null) await updateLog('owner_log', ownerEntry, { target: id })
    },
  }
}

// --- Creating a person (also the first person of a new family) -------------------------------------------------

async function createPerson(
  actor: string,
  household: string,
  crossFamily: boolean,
  p: { email: string; password: string; display_name: string },
  role: 'admin' | 'member',
): Promise<Out> {
  // The sign-up trigger (private.handle_new_user) only lets this account in because of this admin_log row, and puts
  // it in the row's family: keep the order (log first, then createUser).
  const log = await audit(actor, household, crossFamily, 'create', null, p.email)
  if (!log) return fail(NO_AUDIT, 502)
  const { data, error } = await admin.auth.admin.createUser({
    email: p.email,
    password: p.password,
    email_confirm: true,
    user_metadata: { name: p.display_name },
    // Blocked from signing in until we have checked which family the sign-up trigger put them in.
    ban_duration: BAN,
  })
  if (error) {
    await log.failed()
    const taken = /already|exists|registered/i.test(error.message)
    return fail(taken ? 'Der findes allerede en konto med den e-mail.' : 'Kunne ikke oprette personen.', taken ? 409 : 502)
  }
  const userId = data.user.id
  // The sign-up trigger adds the person to the family; make sure it is *this* family.
  const { data: row } = await admin.from('members').select('household_id').eq('user_id', userId).maybeSingle()
  const unban = row?.household_id === household ? await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' }) : null
  // The first person of a new family becomes its admin only now: while they are a plain member, the clean-up below
  // can always delete them (members_keep_an_admin would refuse to delete a family's only admin).
  const promoted =
    unban && !unban.error && role === 'admin'
      ? !(await admin.from('members').update({ role: 'admin' }).eq('user_id', userId).eq('household_id', household)).error
      : true
  if (!unban || unban.error || !promoted) {
    // Never leave a usable account behind: it stays blocked even if this clean-up fails.
    const { error: delErr } = await admin.auth.admin.deleteUser(userId)
    if (delErr) console.error('cleanup of blocked account failed', userId, delErr.message)
    await log.failed()
    return fail('Kunne ikke knytte personen til familien.', 502)
  }
  await log.target(userId)
  return ok({ user_id: userId })
}

// --- Actions on one family's people ------------------------------------------------------------------------------

async function memberAction(a: MemberAction, actor: string, household: string, crossFamily: boolean): Promise<Out> {
  const { data: family, error: famErr } = await admin
    .from('members')
    .select('user_id, display_name, color, role, created_at')
    .eq('household_id', household)
    .order('created_at')
  if (famErr) return fail('Kunne ikke hente familien.', 502)
  const admins = family.filter((m) => m.role === 'admin').map((m) => m.user_id as string)
  const { data: ownerRows, error: oErr } = await admin.from('app_owners').select('user_id')
  if (oErr) return fail('Kunne ikke hente familien.', 502)
  const owners = ownerRows.map((o) => o.user_id as string)

  if (a.action === 'list') {
    const people = await Promise.all(
      family.map(async (m) => {
        const { data } = await admin.auth.admin.getUserById(m.user_id as string)
        return {
          ...m,
          email: data.user?.email ?? null,
          last_sign_in_at: data.user?.last_sign_in_at ?? null,
          mfa: mfaStatus(data.user ?? null),
        }
      }),
    )
    return ok({ people })
  }

  if (a.action === 'create') return await createPerson(actor, household, crossFamily, a, 'member')

  // Everything else acts on someone in this family.
  if (!family.some((m) => m.user_id === a.user_id)) return fail('Personen er ikke i familien.', 404)
  const no = blocked(a, actor, admins, owners)
  if (no) return fail(no, 409)

  const log = await audit(
    actor,
    household,
    crossFamily,
    a.action,
    a.user_id,
    a.action === 'set_email' ? a.email : a.action === 'set_role' ? a.role : a.action === 'set_mfa' ? (a.required ? 'on' : 'off') : null,
  )
  if (!log) return fail(NO_AUDIT, 502)

  if (a.action === 'set_email') {
    const { error } = await admin.auth.admin.updateUserById(a.user_id, { email: a.email, email_confirm: true })
    if (error) {
      await log.failed()
      const taken = /already|exists|registered/i.test(error.message)
      return fail(taken ? 'Den e-mail bruges allerede.' : 'Kunne ikke skifte e-mail.', taken ? 409 : 502)
    }
    return ok()
  }

  if (a.action === 'set_password') {
    const { error } = await admin.auth.admin.updateUserById(a.user_id, { password: a.password })
    if (error) {
      await log.failed()
      return fail('Kunne ikke sætte adgangskoden.', 502)
    }
    return ok()
  }

  if (a.action === 'set_role') {
    const { error } = await admin.from('members').update({ role: a.role }).eq('user_id', a.user_id).eq('household_id', household)
    // The database keeps an admin even when two admins act at once (trigger members_keep_an_admin).
    if (error) {
      await log.failed()
      const last = LAST_ADMIN.test(`${error.message} ${error.hint ?? ''}`)
      return fail(last ? KEEP_ADMIN : 'Kunne ikke skifte rolle.', last ? 409 : 502)
    }
    return ok()
  }

  if (a.action === 'set_mfa') {
    if (!(await setMfaRequired(a.user_id, a.required))) {
      await log.failed()
      return fail('Kunne ikke ændre totrinsbekræftelse.', 502)
    }
    return ok()
  }

  // remove: the account goes; their member row cascades, their items/receipts keep (added_by -> null).
  // Supabase won't delete a user who owns Storage objects: their receipt photos go to an admin of *that* family first
  // (the caller when it is their own family; otherwise one of that family's other admins, falling back to the caller).
  const heir = crossFamily ? (admins.find((id) => id !== a.user_id) ?? actor) : actor
  const { error: moveErr } = await admin.rpc('admin_reassign_photos', { p_from: a.user_id, p_to: heir })
  if (moveErr) {
    await log.failed()
    return fail('Kunne ikke overtage personens kvitteringsbilleder.', 502)
  }
  const { error } = await admin.auth.admin.deleteUser(a.user_id)
  if (error) {
    await log.failed()
    // Possibly the last-admin trigger (two admins removing each other at once).
    const { count } = await admin
      .from('members')
      .select('user_id', { count: 'exact', head: true })
      .eq('household_id', household)
      .eq('role', 'admin')
    return fail(count !== null && count <= 1 ? KEEP_ADMIN : 'Kunne ikke fjerne personen.', 502)
  }
  return ok()
}

// --- Two-step login ---------------------------------------------------------------------------------------------

/** Sets app_metadata.mfa_required (only this function can write it). Off also deletes every code they set up. */
async function setMfaRequired(userId: string, required: boolean): Promise<boolean> {
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error || !data.user) return false
  if (!required) {
    // Codes first: mfa_lock_self needs a verified code, so once they are gone nothing can set the flag back.
    // If a step fails the flag stays on: the person is asked to set it up again, never locked out.
    const { data: list, error: listErr } = await admin.auth.admin.mfa.listFactors({ userId })
    if (listErr) return false
    for (const factor of list.factors) {
      const { error: delErr } = await admin.auth.admin.mfa.deleteFactor({ userId, id: factor.id })
      if (delErr) return false
    }
  }
  const { error: upErr } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { ...data.user.app_metadata, mfa_required: required },
  })
  return !upErr
}

/** A member locks their own two-step login on (only after setting it up), so only an admin can turn it off. */
async function lockOwnMfa(actor: string, household: string): Promise<Out> {
  const { data, error } = await admin.auth.admin.getUserById(actor)
  if (error || !data.user) return fail('Kunne ikke hente din konto.', 502)
  if (mfaStatus(data.user) !== 'on') return fail('Sæt totrinsbekræftelse op først.', 409)
  if (data.user.app_metadata?.mfa_required === true) return ok()
  const log = await audit(actor, household, false, 'mfa_lock_self', actor, null)
  if (!log) return fail(NO_AUDIT, 502)
  const { error: upErr } = await admin.auth.admin.updateUserById(actor, {
    app_metadata: { ...data.user.app_metadata, mfa_required: true },
  })
  if (upErr) {
    await log.failed()
    return fail('Kunne ikke gemme. Prøv igen.', 502)
  }
  // An admin may have turned it off meanwhile (set_mfa off deletes the codes before clearing the flag). If the codes
  // are gone now, that happened before our write landed, so undo it: the admin's "off" wins.
  const { data: after, error: afterErr } = await admin.auth.admin.getUserById(actor)
  if (afterErr || !after.user || mfaStatus(after.user) !== 'on') {
    const { error: undoErr } = await admin.auth.admin.updateUserById(actor, { app_metadata: { mfa_required: false } })
    if (undoErr) console.error('undo of self-lock failed', actor, undoErr.message)
    await log.failed()
    return fail('Totrinsbekræftelse er lige blevet slået fra af en administrator.', 409)
  }
  return ok()
}

// --- Actions on whole families (app owners only) -----------------------------------------------------------------

/**
 * Every object path under `<household>/` (the app writes `<household>/<receipt>/<n>.jpg`; storage RLS only checks the
 * first folder, so look deeper too). Folders come back with `id` null. Paged, so no family is too big. Null on error.
 */
async function photoPaths(prefix: string, depth = 0): Promise<string[] | null> {
  const PAGE = 1000
  const paths: string[] = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin.storage.from(BUCKET).list(prefix, { limit: PAGE, offset })
    if (error) return null
    for (const item of data) {
      const path = `${prefix}/${item.name}`
      if (item.id) paths.push(path)
      else if (depth < 4) {
        const inner = await photoPaths(path, depth + 1)
        if (inner === null) return null
        paths.push(...inner)
      }
    }
    if (data.length < PAGE) return paths
  }
}

async function familyAction(a: FamilyAction, actor: string, mine: string | null): Promise<Out> {
  if (a.action === 'families') {
    const [{ data: homes, error: hErr }, { data: people, error: pErr }] = await Promise.all([
      admin.from('households').select('id, name, created_at').order('created_at'),
      admin.from('members').select('household_id, role'),
    ])
    if (hErr || pErr) return fail('Kunne ikke hente familierne.', 502)
    const families = homes.map((h) => ({
      id: h.id,
      name: h.name,
      created_at: h.created_at,
      members: people.filter((p) => p.household_id === h.id).length,
      admins: people.filter((p) => p.household_id === h.id && p.role === 'admin').length,
      mine: h.id === mine,
    }))
    return ok({ families })
  }

  if (a.action === 'create_family') {
    const entry = await insertLog('owner_log', { actor, action: 'create_family', household_id: null, target: null, detail: a.name })
    if (entry === null) return fail(NO_AUDIT, 502)
    const { data: household, error } = await admin.rpc('admin_create_household', { p_name: a.name })
    if (error || typeof household !== 'string') {
      await updateLog('owner_log', entry, { action: 'create_family_failed' })
      return fail('Kunne ikke oprette familien.', 502)
    }
    await updateLog('owner_log', entry, { household_id: household })
    const first = await createPerson(actor, household, true, a, 'admin')
    if (first.status !== 200) {
      // No family without a first person: take the empty family away again.
      const { error: delErr } = await admin.rpc('admin_delete_household', { p_household: household })
      if (delErr) console.error('cleanup of empty family failed', household, delErr.message)
      await updateLog('owner_log', entry, { action: 'create_family_failed' })
      return first
    }
    return ok({ household_id: household, user_id: first.body.user_id })
  }

  // delete_family: the whole family and everything in it. Can't be undone (no backups on the Free plan).
  const household = a.household_id
  const { data: home, error: hErr } = await admin.from('households').select('id, name').eq('id', household).maybeSingle()
  if (hErr) return fail('Kunne ikke hente familien.', 502)
  if (!home) return fail('Familien findes ikke.', 404)
  if (!confirmsName(a.confirm_name, home.name as string)) return fail('Navnet passer ikke. Skriv familiens navn præcis.', 400)
  const { data: people, error: pErr } = await admin.from('members').select('user_id').eq('household_id', household)
  if (pErr) return fail('Kunne ikke hente familien.', 502)
  const ids = people.map((p) => p.user_id as string)
  if (ids.includes(actor)) return fail('Du kan ikke slette din egen familie.', 409)
  // The database refuses this too (admin_delete_household), but only after accounts are blocked and photos removed.
  const { data: ownerRows, error: oErr } = await admin
    .from('app_owners')
    .select('user_id')
    .in('user_id', ids.length ? ids : [actor])
  if (oErr) return fail('Kunne ikke hente familien.', 502)
  if (ownerRows.length) return fail('En ejer af appen er med i familien, så den kan ikke slettes.', 409)

  const entry = await insertLog('owner_log', {
    actor,
    action: 'delete_family',
    household_id: household,
    target: null,
    detail: `${home.name as string} (${ids.length} personer)`.slice(0, 300),
  })
  if (entry === null) return fail(NO_AUDIT, 502)
  const blockedIds: string[] = []
  // A step failed before the family was deleted: let everyone in again and say what happened.
  const failed = async (message: string) => {
    for (const id of blockedIds) {
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: 'none' })
      if (error) console.error('unblock after failed delete_family failed', id, error.message)
    }
    await updateLog('owner_log', entry, { action: 'delete_family_failed' })
    return fail(message, 502)
  }

  // 1) Block every login first, so nobody keeps using the family while it is taken apart.
  for (const id of ids) {
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: BAN })
    if (error) return await failed('Kunne ikke spærre familiens konti. Intet er slettet; prøv igen.')
    blockedIds.push(id)
  }
  // 2) Receipt photos (Supabase won't delete an account that still owns Storage objects).
  const paths = await photoPaths(household)
  if (paths === null) return await failed('Kunne ikke finde familiens kvitteringsbilleder. Intet er slettet; prøv igen.')
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from(BUCKET).remove(paths.slice(i, i + 100))
    if (error) return await failed('Kunne ikke slette alle familiens kvitteringsbilleder. Familien er ikke slettet; prøv igen.')
  }
  // 3) The family and all its rows (cascade). Refused by the database if an app owner belongs to it.
  const { error: dErr } = await admin.rpc('admin_delete_household', { p_household: household })
  if (dErr) return await failed('Kunne ikke slette familien. Prøv igen.')
  // 4) The accounts. A failure here leaves a blocked account without a family: harmless, retried by hand.
  const left: string[] = []
  for (const id of ids) {
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) {
      console.error('account delete failed', id, error.message)
      left.push(id)
    }
  }
  if (left.length) {
    await updateLog('owner_log', entry, { action: 'delete_family_partial' })
    return ok({ ok: true, accounts_left: left.length })
  }
  return ok()
}

// --- Entry point -------------------------------------------------------------------------------------------------

Deno.serve(async (req) => {
  const origin = allowedOrigin(req.headers.get('origin'))
  if (req.method === 'OPTIONS') return reply(null, 204, origin)
  if (req.method !== 'POST') return reply({ error: 'Brug POST.' }, 405, origin)

  // Who is asking?
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: auth, error: authErr } = await admin.auth.getUser(token)
  if (authErr || !auth.user) return reply({ error: 'Log ind igen.' }, 401, origin)
  const actor = auth.user.id

  const [{ data: me, error: meErr }, { data: ownerRow, error: ownerErr }] = await Promise.all([
    admin.from('members').select('household_id, role').eq('user_id', actor).maybeSingle(),
    admin.from('app_owners').select('user_id').eq('user_id', actor).maybeSingle(),
  ])
  // A failed lookup is not "not an admin": say so, so a permissions problem isn't mistaken for one.
  if (meErr || ownerErr) {
    console.error('role lookup failed', (meErr ?? ownerErr)?.message)
    return reply({ error: 'Kunne ikke hente din rolle. Prøv igen.' }, 502, origin)
  }
  const caller = { mine: (me?.household_id as string | undefined) ?? null, isAdmin: me?.role === 'admin', isOwner: !!ownerRow }

  const text = await req.text()
  if (text.length > MAX_BODY) return reply({ error: 'For stor forespørgsel.' }, 413, origin)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return reply({ error: 'Ugyldig forespørgsel.' }, 400, origin)
  }
  const a = parseAction(body)
  if ('error' in a) return reply(a, 400, origin)
  // Only locking your own two-step login is open to every member; everything else is for admins and app owners.
  if (!isSelfAction(a) && !caller.isAdmin && !caller.isOwner) return reply({ error: 'Kun administratoren kan det.' }, 403, origin)
  // auth.getUser accepted this token, so its claims are genuine.
  if (needsCodeFirst(a, auth.user.factors, tokenAal(token)))
    return reply({ error: 'Indtast koden fra Adgangskoder først (log ud og ind igen).' }, 403, origin)
  const sc = scope(a, caller)
  if ('error' in sc) return reply(sc, 403, origin)

  const out = isSelfAction(a)
    ? await lockOwnMfa(actor, sc.household as string)
    : isFamilyAction(a)
      ? await familyAction(a, actor, caller.mine)
      : await memberAction(a, actor, sc.household as string, sc.crossFamily)
  return reply(out.body, out.status, origin)
})
