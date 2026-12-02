import { describe, expect, it } from 'vitest'
import { allowedOrigin, blocked, confirmsName, mfaStatus, needsCodeFirst, parseAction, scope, tokenAal } from './rules'

const ID = '23c4600a-4ec6-4fb2-a431-a79738ec67c7'
const OTHER = 'dc28a11a-0308-4a43-9f9a-0b08bcbdcdd4'

describe('parseAction', () => {
  it('accepts valid actions and normalises e-mail', () => {
    expect(parseAction({ action: 'list' })).toEqual({ action: 'list' })
    expect(parseAction({ action: 'set_email', user_id: ID, email: ' Marie@Example.DK ' })).toEqual({
      action: 'set_email',
      user_id: ID,
      email: 'marie@example.dk',
    })
    expect(parseAction({ action: 'set_password', user_id: ID, password: 'hemmelig1' })).toEqual({
      action: 'set_password',
      user_id: ID,
      password: 'hemmelig1',
    })
    expect(parseAction({ action: 'create', email: 'a@b.dk', password: '12345678', display_name: ' Anna ' })).toEqual({
      action: 'create',
      email: 'a@b.dk',
      password: '12345678',
      display_name: 'Anna',
    })
  })
  it('refuses bad input', () => {
    expect(parseAction(null)).toHaveProperty('error')
    expect(parseAction({ action: 'drop_table' })).toHaveProperty('error')
    expect(parseAction({ action: 'set_email', user_id: 'x', email: 'a@b.dk' })).toEqual({ error: 'Ukendt person.' })
    expect(parseAction({ action: 'set_email', user_id: ID, email: 'nope' })).toEqual({ error: 'Skriv en gyldig e-mail.' })
    expect(parseAction({ action: 'set_password', user_id: ID, password: 'short' })).toHaveProperty('error')
    expect(parseAction({ action: 'set_password', user_id: ID, password: 'x'.repeat(73) })).toHaveProperty('error')
    expect(parseAction({ action: 'set_role', user_id: ID, role: 'owner' })).toHaveProperty('error')
    expect(parseAction({ action: 'create', email: 'a@b.dk', password: '12345678', display_name: '' })).toHaveProperty('error')
  })
})

describe('blocked', () => {
  it('keeps at least one admin and never removes yourself', () => {
    expect(blocked({ action: 'remove', user_id: ID }, ID, [ID])).toBe('Du kan ikke fjerne dig selv.')
    expect(blocked({ action: 'set_role', user_id: ID, role: 'member' }, ID, [ID])).toBe('Familien skal have mindst én administrator.')
    expect(blocked({ action: 'set_role', user_id: ID, role: 'member' }, ID, [ID, OTHER])).toBeNull()
    expect(blocked({ action: 'remove', user_id: OTHER }, ID, [ID])).toBeNull()
  })
})

describe('blocked: app owners', () => {
  it("lets nobody but the owner change the owner's account", () => {
    const admins = [ID, OTHER]
    for (const a of [
      { action: 'set_password', user_id: ID, password: 'hemmelig1' },
      { action: 'set_email', user_id: ID, email: 'a@b.dk' },
      { action: 'set_role', user_id: ID, role: 'member' },
      { action: 'remove', user_id: ID },
    ] as const)
      expect(blocked(a, OTHER, admins, [ID])).toBe('Kun personen selv kan ændre denne konto.')
    expect(blocked({ action: 'set_password', user_id: ID, password: 'hemmelig1' }, ID, admins, [ID])).toBeNull()
    expect(blocked({ action: 'set_password', user_id: OTHER, password: 'hemmelig1' }, ID, admins, [ID])).toBeNull()
  })
})

describe('allowedOrigin', () => {
  it('allows the app, previews and localhost only', () => {
    expect(allowedOrigin('https://homehubb.stefan96larsen.workers.dev')).not.toBeNull()
    expect(allowedOrigin('https://feature-admin-homehubb.stefan96larsen.workers.dev')).not.toBeNull()
    expect(allowedOrigin('http://localhost:5173')).not.toBeNull()
    expect(allowedOrigin('https://evil.example.com')).toBeNull()
    expect(allowedOrigin('https://homehubb.stefan96larsen.workers.dev.evil.com')).toBeNull()
    expect(allowedOrigin(null)).toBeNull()
  })
})

describe('several families', () => {
  const MINE = '11111111-1111-4111-8111-111111111111'
  const THEIRS = '22222222-2222-4222-8222-222222222222'
  const owner = { mine: MINE, isAdmin: true, isOwner: true }
  const admin = { mine: MINE, isAdmin: true, isOwner: false }
  const member = { mine: MINE, isAdmin: false, isOwner: false }

  it('parses family actions and an optional household_id', () => {
    expect(parseAction({ action: 'families' })).toEqual({ action: 'families' })
    expect(
      parseAction({ action: 'create_family', name: ' Familien Hansen ', display_name: 'Mia', email: 'Mia@B.dk', password: '12345678' }),
    ).toEqual({ action: 'create_family', name: 'Familien Hansen', display_name: 'Mia', email: 'mia@b.dk', password: '12345678' })
    expect(parseAction({ action: 'delete_family', household_id: THEIRS, confirm_name: 'x' })).toEqual({
      action: 'delete_family',
      household_id: THEIRS,
      confirm_name: 'x',
    })
    expect(parseAction({ action: 'list', household_id: THEIRS })).toEqual({ action: 'list', household_id: THEIRS })
    expect(parseAction({ action: 'list', household_id: 'nope' })).toEqual({ error: 'Ukendt familie.' })
    expect(parseAction({ action: 'delete_family', confirm_name: 'x' })).toEqual({ error: 'Ukendt familie.' })
    expect(parseAction({ action: 'delete_family', household_id: THEIRS, confirm_name: ' ' })).toHaveProperty('error')
    expect(parseAction({ action: 'create_family', name: '', display_name: 'Mia', email: 'a@b.dk', password: '12345678' })).toHaveProperty(
      'error',
    )
  })

  it('lets admins act only on their own family', () => {
    expect(scope({ action: 'list' }, admin)).toEqual({ household: MINE, crossFamily: false })
    expect(scope({ action: 'list', household_id: MINE }, admin)).toEqual({ household: MINE, crossFamily: false })
    expect(scope({ action: 'list', household_id: THEIRS }, admin)).toHaveProperty('error')
    expect(scope({ action: 'remove', user_id: ID, household_id: THEIRS }, admin)).toHaveProperty('error')
    expect(scope({ action: 'families' }, admin)).toHaveProperty('error')
    expect(scope({ action: 'create_family', name: 'X', display_name: 'Y', email: 'a@b.dk', password: '12345678' }, admin)).toHaveProperty(
      'error',
    )
    expect(scope({ action: 'list' }, member)).toHaveProperty('error')
    expect(scope({ action: 'list' }, { mine: null, isAdmin: false, isOwner: false })).toHaveProperty('error')
  })

  it('lets the owner act on any family, but not delete their own', () => {
    expect(scope({ action: 'list', household_id: THEIRS }, owner)).toEqual({ household: THEIRS, crossFamily: true })
    expect(scope({ action: 'families' }, owner)).toEqual({ household: null, crossFamily: true })
    expect(scope({ action: 'delete_family', household_id: THEIRS, confirm_name: 'x' }, owner)).toEqual({
      household: THEIRS,
      crossFamily: true,
    })
    expect(scope({ action: 'delete_family', household_id: MINE, confirm_name: 'x' }, owner)).toEqual({
      error: 'Du kan ikke slette din egen familie.',
    })
  })

  it('confirms deletion only with the family name', () => {
    expect(confirmsName(' familien hansen ', 'Familien Hansen')).toBe(true)
    expect(confirmsName('ÆBLE', 'æble')).toBe(true)
    expect(confirmsName('Familien', 'Familien Hansen')).toBe(false)
  })
})

describe('two-step login', () => {
  it('parses set_mfa and mfa_lock_self', () => {
    expect(parseAction({ action: 'set_mfa', user_id: ID, required: true })).toEqual({ action: 'set_mfa', user_id: ID, required: true })
    expect(parseAction({ action: 'set_mfa', user_id: ID, required: 'yes' })).toHaveProperty('error')
    expect(parseAction({ action: 'set_mfa', user_id: 'x', required: false })).toEqual({ error: 'Ukendt person.' })
    // Always the caller's own account: a household_id or user_id in the body is ignored.
    expect(parseAction({ action: 'mfa_lock_self', user_id: ID, household_id: OTHER })).toEqual({ action: 'mfa_lock_self' })
  })
  it('lets every member lock their own, but only admins set it for others', () => {
    const member = { mine: ID, isAdmin: false, isOwner: false }
    expect(scope({ action: 'mfa_lock_self' }, member)).toEqual({ household: ID, crossFamily: false })
    expect(scope({ action: 'mfa_lock_self' }, { ...member, mine: null })).toHaveProperty('error')
    expect(scope({ action: 'set_mfa', user_id: OTHER, required: false }, member)).toHaveProperty('error')
    expect(scope({ action: 'set_mfa', user_id: OTHER, required: false }, { ...member, isAdmin: true })).toEqual({
      household: ID,
      crossFamily: false,
    })
  })
  it("protects an app owner's account from other admins", () => {
    expect(blocked({ action: 'set_mfa', user_id: OTHER, required: false }, ID, [ID, OTHER], [OTHER])).not.toBeNull()
    expect(blocked({ action: 'set_mfa', user_id: OTHER, required: false }, OTHER, [ID, OTHER], [OTHER])).toBeNull()
  })
  it('reports status from verified factors and the requirement', () => {
    expect(mfaStatus({ factors: [{ status: 'verified' }] })).toBe('on')
    expect(mfaStatus({ app_metadata: { mfa_required: true }, factors: [{ status: 'unverified' }] })).toBe('pending')
    expect(mfaStatus({ app_metadata: { mfa_required: 'true' } })).toBe('off')
    expect(mfaStatus({ app_metadata: {} })).toBe('off')
    expect(mfaStatus(null)).toBe('off')
  })
})

describe('code before admin actions', () => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const tok = (o: object) => `${b64({ alg: 'ES256' })}.${b64(o)}.sig`
  const verified = [{ status: 'verified' }]
  it('reads aal from the token', () => {
    expect(tokenAal(tok({ aal: 'aal2' }))).toBe('aal2')
    expect(tokenAal(tok({}))).toBeNull()
    expect(tokenAal('junk')).toBeNull()
  })
  it('refuses admin actions on a password-only session when a code is set up', () => {
    expect(needsCodeFirst({ action: 'set_mfa', user_id: ID, required: false }, verified, 'aal1')).toBe(true)
    expect(needsCodeFirst({ action: 'list' }, verified, null)).toBe(true)
    expect(needsCodeFirst({ action: 'set_mfa', user_id: ID, required: false }, verified, 'aal2')).toBe(false)
  })
  it('lets people without a code, and locking your own, through', () => {
    expect(needsCodeFirst({ action: 'list' }, [], 'aal1')).toBe(false)
    expect(needsCodeFirst({ action: 'list' }, [{ status: 'unverified' }], 'aal1')).toBe(false)
    expect(needsCodeFirst({ action: 'mfa_lock_self' }, verified, 'aal1')).toBe(false)
  })
})
