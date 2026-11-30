// Edge Function: admin-users — the family admin manages accounts from the app's Settings.
//
// The only place that uses Supabase's secret key: it is injected by Supabase into this function's
// environment (SUPABASE_SECRET_KEYS / SUPABASE_SERVICE_ROLE_KEY) and is never in the app or repo.
// Every request must carry a signed-in user's token; that user must be an admin of a household,
// and every target must be a member of the same household. Passwords are never logged or returned.
//
// Deployed with verify_jwt = false: the token is checked here with auth.getUser (works with both
// the legacy JWT secret and the new signing keys).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { allowedOrigin, blocked, parseAction } from './rules.ts'

const url = Deno.env.get('SUPABASE_URL')!
const secretKey =
  (JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>)['default'] ??
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })

const MAX_BODY = 10_000
const LAST_ADMIN = /keep an admin|last_admin/i
const KEEP_ADMIN = 'Familien skal have mindst én administrator.'

function reply(body: unknown, status: number, origin: string | null) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin' }
  if (origin) {
    headers['access-control-allow-origin'] = origin
    headers['access-control-allow-headers'] = 'authorization, apikey, content-type, x-client-info'
    headers['access-control-allow-methods'] = 'POST, OPTIONS'
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers })
}

Deno.serve(async (req) => {
  const origin = allowedOrigin(req.headers.get('origin'))
  if (req.method === 'OPTIONS') return reply(null, 204, origin)
  if (req.method !== 'POST') return reply({ error: 'Brug POST.' }, 405, origin)

  // Who is asking?
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: auth, error: authErr } = await admin.auth.getUser(token)
  if (authErr || !auth.user) return reply({ error: 'Log ind igen.' }, 401, origin)
  const actor = auth.user.id

  const { data: me, error: meErr } = await admin.from('members').select('household_id, role').eq('user_id', actor).maybeSingle()
  // A failed lookup is not "not an admin": say so, so a permissions problem isn't mistaken for one.
  if (meErr) {
    console.error('members lookup failed', meErr.message)
    return reply({ error: 'Kunne ikke hente din rolle. Prøv igen.' }, 502, origin)
  }
  if (!me || me.role !== 'admin') return reply({ error: 'Kun administratoren kan det.' }, 403, origin)
  const household = me.household_id as string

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

  const { data: family, error: famErr } = await admin
    .from('members')
    .select('user_id, display_name, color, role, created_at')
    .eq('household_id', household)
    .order('created_at')
  if (famErr) return reply({ error: 'Kunne ikke hente familien.' }, 502, origin)
  const admins = family.filter((m) => m.role === 'admin').map((m) => m.user_id as string)

  // Audit first: the entry is written before the change, and no entry means no change.
  // If the change then fails, the entry is marked "<action>_failed".
  const audit = async (action: string, target: string | null, detail: string | null = null): Promise<number | null> => {
    const { data, error } = await admin
      .from('admin_log')
      .insert({ household_id: household, actor, action, target, detail })
      .select('id')
      .single()
    if (error) {
      console.error('admin_log insert failed', error.message)
      return null
    }
    return data.id as number
  }
  const failed = async (id: number, action: string) => {
    const { error } = await admin
      .from('admin_log')
      .update({ action: `${action}_failed` })
      .eq('id', id)
    if (error) console.error('admin_log update failed', error.message)
  }
  const NO_AUDIT = 'Kunne ikke logge handlingen, så den blev ikke udført. Prøv igen.'

  if (a.action === 'list') {
    const people = await Promise.all(
      family.map(async (m) => {
        const { data } = await admin.auth.admin.getUserById(m.user_id as string)
        return { ...m, email: data.user?.email ?? null, last_sign_in_at: data.user?.last_sign_in_at ?? null }
      }),
    )
    return reply({ people }, 200, origin)
  }

  if (a.action === 'create') {
    const entry = await audit('create', null, a.email)
    if (entry === null) return reply({ error: NO_AUDIT }, 502, origin)
    const { data, error } = await admin.auth.admin.createUser({
      email: a.email,
      password: a.password,
      email_confirm: true,
      user_metadata: { name: a.display_name },
      // Blocked from signing in until we have checked which family the sign-up trigger put them in.
      ban_duration: '876000h',
    })
    if (error) {
      await failed(entry, 'create')
      const taken = /already|exists|registered/i.test(error.message)
      return reply(
        { error: taken ? 'Der findes allerede en konto med den e-mail.' : 'Kunne ikke oprette personen.' },
        taken ? 409 : 502,
        origin,
      )
    }
    // The sign-up trigger adds the person to the family; make sure it is *this* family.
    const { data: row } = await admin.from('members').select('household_id').eq('user_id', data.user.id).maybeSingle()
    const unban = row?.household_id === household ? await admin.auth.admin.updateUserById(data.user.id, { ban_duration: 'none' }) : null
    if (!unban || unban.error) {
      // Never leave a usable account behind: it stays blocked even if this clean-up fails.
      const { error: delErr } = await admin.auth.admin.deleteUser(data.user.id)
      if (delErr) console.error('cleanup of blocked account failed', data.user.id, delErr.message)
      await failed(entry, 'create')
      return reply({ error: 'Kunne ikke knytte personen til familien.' }, 502, origin)
    }
    const { error: tErr } = await admin.from('admin_log').update({ target: data.user.id }).eq('id', entry)
    if (tErr) console.error('admin_log update failed', tErr.message)
    return reply({ user_id: data.user.id }, 200, origin)
  }

  // Everything else acts on someone in this family.
  if (!family.some((m) => m.user_id === a.user_id)) return reply({ error: 'Personen er ikke i familien.' }, 404, origin)
  const no = blocked(a, actor, admins)
  if (no) return reply({ error: no }, 409, origin)

  const entry = await audit(a.action, a.user_id, a.action === 'set_email' ? a.email : a.action === 'set_role' ? a.role : null)
  if (entry === null) return reply({ error: NO_AUDIT }, 502, origin)

  if (a.action === 'set_email') {
    const { error } = await admin.auth.admin.updateUserById(a.user_id, { email: a.email, email_confirm: true })
    if (error) {
      await failed(entry, a.action)
      const taken = /already|exists|registered/i.test(error.message)
      return reply({ error: taken ? 'Den e-mail bruges allerede.' : 'Kunne ikke skifte e-mail.' }, taken ? 409 : 502, origin)
    }
    return reply({ ok: true }, 200, origin)
  }

  if (a.action === 'set_password') {
    const { error } = await admin.auth.admin.updateUserById(a.user_id, { password: a.password })
    if (error) {
      await failed(entry, a.action)
      return reply({ error: 'Kunne ikke sætte adgangskoden.' }, 502, origin)
    }
    return reply({ ok: true }, 200, origin)
  }

  if (a.action === 'set_role') {
    const { error } = await admin.from('members').update({ role: a.role }).eq('user_id', a.user_id).eq('household_id', household)
    // The database keeps an admin even when two admins act at once (trigger members_keep_an_admin).
    if (error) {
      await failed(entry, a.action)
      const last = LAST_ADMIN.test(`${error.message} ${error.hint ?? ''}`)
      return reply({ error: last ? KEEP_ADMIN : 'Kunne ikke skifte rolle.' }, last ? 409 : 502, origin)
    }
    return reply({ ok: true }, 200, origin)
  }

  // remove: the account goes; their member row cascades, their items/receipts keep (added_by -> null).
  // Supabase won't delete a user who owns Storage objects: their receipt photos go to the admin first.
  const { error: moveErr } = await admin.rpc('admin_reassign_photos', { p_from: a.user_id, p_to: actor })
  if (moveErr) {
    await failed(entry, a.action)
    return reply({ error: 'Kunne ikke overtage personens kvitteringsbilleder.' }, 502, origin)
  }
  const { error } = await admin.auth.admin.deleteUser(a.user_id)
  if (error) {
    await failed(entry, a.action)
    // Possibly the last-admin trigger (two admins removing each other at once).
    const { count } = await admin
      .from('members')
      .select('user_id', { count: 'exact', head: true })
      .eq('household_id', household)
      .eq('role', 'admin')
    return reply({ error: count !== null && count <= 1 ? KEEP_ADMIN : 'Kunne ikke fjerne personen.' }, 502, origin)
  }
  return reply({ ok: true }, 200, origin)
})
