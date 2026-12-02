/**
 * Input rules for the admin-users Edge Function (pure, no Deno APIs; tested in rules.test.ts).
 */
/** Actions on the people of one family: the caller's own, or (app owners only) another one via `household_id`. */
export type MemberAction = (
  | { action: 'list' }
  | { action: 'set_email'; user_id: string; email: string }
  | { action: 'set_password'; user_id: string; password: string }
  | { action: 'set_role'; user_id: string; role: 'admin' | 'member' }
  | { action: 'create'; email: string; password: string; display_name: string }
  | { action: 'remove'; user_id: string }
  /** Two-step login: required (the person must set it up) or off (requirement and their codes removed). */
  | { action: 'set_mfa'; user_id: string; required: boolean }
) & { household_id?: string }

/** Actions on whole families (app owners only). */
export type FamilyAction =
  | { action: 'families' }
  | { action: 'create_family'; name: string; display_name: string; email: string; password: string }
  | { action: 'delete_family'; household_id: string; confirm_name: string }

/**
 * Any member, on their own account: after setting up two-step login themselves, they lock it on, so only an admin
 * can turn it off again (app_metadata, which the person can't change).
 */
export type SelfAction = { action: 'mfa_lock_self' }

export type AdminAction = MemberAction | FamilyAction | SelfAction

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/

export const validEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 254 && EMAIL.test(v)
/** 8–72 characters (bcrypt's limit), not only spaces. */
export const validPassword = (v: unknown): v is string => typeof v === 'string' && v.length >= 8 && v.length <= 72 && v.trim().length > 0
export const validName = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 40
export const validFamilyName = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 80

/** The request body as one of the allowed actions, or a Danish error message. */
export function parseAction(body: unknown): AdminAction | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Ugyldig forespørgsel.' }
  const b = body as Record<string, unknown>
  const id = typeof b.user_id === 'string' && UUID.test(b.user_id) ? b.user_id : null
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : b.email
  // Optional on member actions: which family (default: the caller's own).
  if (b.household_id !== undefined && !(typeof b.household_id === 'string' && UUID.test(b.household_id)))
    return { error: 'Ukendt familie.' }
  if (b.action === 'mfa_lock_self') return { action: 'mfa_lock_self' }
  const member = parseMemberAction(b, id, email)
  if (member === null) return parseFamilyAction(b, email)
  if ('error' in member) return member
  return typeof b.household_id === 'string' ? { ...member, household_id: b.household_id } : member
}

function parseFamilyAction(b: Record<string, unknown>, email: unknown): FamilyAction | { error: string } {
  switch (b.action) {
    case 'families':
      return { action: 'families' }
    case 'create_family':
      if (!validFamilyName(b.name)) return { error: 'Skriv et navn til familien (højst 80 tegn).' }
      if (!validName(b.display_name)) return { error: 'Skriv et navn (højst 40 tegn).' }
      if (!validEmail(email)) return { error: 'Skriv en gyldig e-mail.' }
      if (!validPassword(b.password)) return { error: 'Adgangskoden skal være 8–72 tegn.' }
      return { action: 'create_family', name: b.name.trim(), display_name: b.display_name.trim(), email, password: b.password }
    case 'delete_family':
      if (typeof b.household_id !== 'string') return { error: 'Ukendt familie.' }
      if (typeof b.confirm_name !== 'string' || !b.confirm_name.trim()) return { error: 'Skriv familiens navn for at bekræfte.' }
      return { action: 'delete_family', household_id: b.household_id, confirm_name: b.confirm_name }
    default:
      return { error: 'Ukendt handling.' }
  }
}

/** A member action, an error, or null when the action is not a member action. */
function parseMemberAction(b: Record<string, unknown>, id: string | null, email: unknown): MemberAction | { error: string } | null {
  switch (b.action) {
    case 'list':
      return { action: 'list' }
    case 'set_email':
      if (!id) return { error: 'Ukendt person.' }
      return validEmail(email) ? { action: 'set_email', user_id: id, email } : { error: 'Skriv en gyldig e-mail.' }
    case 'set_password':
      if (!id) return { error: 'Ukendt person.' }
      return validPassword(b.password)
        ? { action: 'set_password', user_id: id, password: b.password }
        : { error: 'Adgangskoden skal være 8–72 tegn.' }
    case 'set_role':
      if (!id) return { error: 'Ukendt person.' }
      return b.role === 'admin' || b.role === 'member' ? { action: 'set_role', user_id: id, role: b.role } : { error: 'Ukendt rolle.' }
    case 'create':
      if (!validName(b.display_name)) return { error: 'Skriv et navn (højst 40 tegn).' }
      if (!validEmail(email)) return { error: 'Skriv en gyldig e-mail.' }
      if (!validPassword(b.password)) return { error: 'Adgangskoden skal være 8–72 tegn.' }
      return { action: 'create', email, password: b.password, display_name: b.display_name.trim() }
    case 'remove':
      return id ? { action: 'remove', user_id: id } : { error: 'Ukendt person.' }
    case 'set_mfa':
      if (!id) return { error: 'Ukendt person.' }
      return typeof b.required === 'boolean' ? { action: 'set_mfa', user_id: id, required: b.required } : { error: 'Ugyldig forespørgsel.' }
    default:
      return null
  }
}

export const isSelfAction = (a: AdminAction): a is SelfAction => a.action === 'mfa_lock_self'

export const isFamilyAction = (a: AdminAction): a is FamilyAction =>
  a.action === 'families' || a.action === 'create_family' || a.action === 'delete_family'

/**
 * Which family a request acts on, or why the caller may not. Admins act on their own family only; app owners on any
 * family and on whole families. `mine` is the caller's family (null if they have none).
 */
export function scope(
  a: AdminAction,
  caller: { mine: string | null; isAdmin: boolean; isOwner: boolean },
): { household: string | null; crossFamily: boolean } | { error: string } {
  const NO = { error: 'Kun administratoren kan det.' }
  // Your own account, in your own family: every member.
  if (isSelfAction(a)) return caller.mine ? { household: caller.mine, crossFamily: false } : NO
  if (isFamilyAction(a)) {
    if (!caller.isOwner) return NO
    if (a.action === 'delete_family' && a.household_id === caller.mine) return { error: 'Du kan ikke slette din egen familie.' }
    return { household: a.action === 'delete_family' ? a.household_id : null, crossFamily: true }
  }
  const household = a.household_id ?? caller.mine
  if (!household) return NO
  if (household === caller.mine) return caller.isAdmin || caller.isOwner ? { household, crossFamily: false } : NO
  return caller.isOwner ? { household, crossFamily: true } : NO
}

/** The typed confirmation matches the family's name (spaces around and letter case don't matter). */
export const confirmsName = (typed: string, name: string): boolean =>
  typed.trim().toLocaleLowerCase('da') === name.trim().toLocaleLowerCase('da')

/**
 * Why an admin may not do this to this person (null = allowed). The household must keep an admin, and an app owner's
 * account can only be changed by that owner: otherwise another admin in the owner's family could reset the owner's
 * password, sign in as them and manage every family (or remove them and with them the owner role).
 */
export function blocked(a: MemberAction, actorId: string, admins: string[], owners: string[] = []): string | null {
  if (a.action !== 'list' && a.action !== 'create' && owners.includes(a.user_id) && a.user_id !== actorId)
    return 'Kun personen selv kan ændre denne konto.'
  if (a.action === 'remove' && a.user_id === actorId) return 'Du kan ikke fjerne dig selv.'
  if (a.action === 'remove' && admins.includes(a.user_id) && admins.length <= 1) return 'Familien skal have mindst én administrator.'
  if (a.action === 'set_role' && a.role === 'member' && admins.includes(a.user_id) && admins.length <= 1)
    return 'Familien skal have mindst én administrator.'
  return null
}

/** The `aal` claim of a token that auth.getUser has already accepted (null if unreadable). */
export function tokenAal(token: string): string | null {
  try {
    const part = token.split('.')[1] ?? ''
    const base64 = part
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(part.length / 4) * 4, '=')
    const aal = (JSON.parse(atob(base64)) as { aal?: unknown }).aal
    return typeof aal === 'string' ? aal : null
  } catch {
    return null
  }
}

/**
 * A caller with two-step login on must have entered the code (aal2) before any admin action: otherwise a stolen
 * password alone could turn the code off or reset other people's passwords. Locking your own on is always allowed.
 */
export function needsCodeFirst(a: AdminAction, factors: { status: string }[] | undefined, aal: string | null): boolean {
  if (isSelfAction(a)) return false
  return (factors ?? []).some((f) => f.status === 'verified') && aal !== 'aal2'
}

/** A person's two-step login as the admin list shows it: on (a verified code), pending (required, not set up yet) or off. */
export function mfaStatus(
  user: { app_metadata?: Record<string, unknown>; factors?: { status: string }[] } | null,
): 'on' | 'pending' | 'off' {
  if (user?.factors?.some((f) => f.status === 'verified')) return 'on'
  return user?.app_metadata?.mfa_required === true ? 'pending' : 'off'
}

/** Browsers allowed to call the function: the app, its branch previews and local development. */
export function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null
  return /^https:\/\/([a-z0-9-]+-)?homehubb\.stefan96larsen\.workers\.dev$/.test(origin) || /^http:\/\/localhost:\d{2,5}$/.test(origin)
    ? origin
    : null
}
