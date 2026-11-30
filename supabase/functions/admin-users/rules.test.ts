import { describe, expect, it } from 'vitest'
import { allowedOrigin, blocked, parseAction } from './rules'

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
