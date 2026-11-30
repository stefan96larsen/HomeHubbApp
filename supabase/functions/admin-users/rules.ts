/**
 * Input rules for the admin-users Edge Function (pure, no Deno APIs; tested in rules.test.ts).
 */
export type AdminAction =
  | { action: 'list' }
  | { action: 'set_email'; user_id: string; email: string }
  | { action: 'set_password'; user_id: string; password: string }
  | { action: 'set_role'; user_id: string; role: 'admin' | 'member' }
  | { action: 'create'; email: string; password: string; display_name: string }
  | { action: 'remove'; user_id: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/

export const validEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 254 && EMAIL.test(v)
/** 8–72 characters (bcrypt's limit), not only spaces. */
export const validPassword = (v: unknown): v is string => typeof v === 'string' && v.length >= 8 && v.length <= 72 && v.trim().length > 0
export const validName = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 40

/** The request body as one of the allowed actions, or a Danish error message. */
export function parseAction(body: unknown): AdminAction | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Ugyldig forespørgsel.' }
  const b = body as Record<string, unknown>
  const id = typeof b.user_id === 'string' && UUID.test(b.user_id) ? b.user_id : null
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : b.email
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
    default:
      return { error: 'Ukendt handling.' }
  }
}

/** Why an admin may not do this to this person (null = allowed). The household must keep an admin. */
export function blocked(a: AdminAction, actorId: string, admins: string[]): string | null {
  if (a.action === 'remove' && a.user_id === actorId) return 'Du kan ikke fjerne dig selv.'
  if (a.action === 'remove' && admins.includes(a.user_id) && admins.length <= 1) return 'Familien skal have mindst én administrator.'
  if (a.action === 'set_role' && a.role === 'member' && admins.includes(a.user_id) && admins.length <= 1)
    return 'Familien skal have mindst én administrator.'
  return null
}

/** Browsers allowed to call the function: the app, its branch previews and local development. */
export function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null
  return /^https:\/\/([a-z0-9-]+-)?homehubb\.stefan96larsen\.workers\.dev$/.test(origin) || /^http:\/\/localhost:\d{2,5}$/.test(origin)
    ? origin
    : null
}
