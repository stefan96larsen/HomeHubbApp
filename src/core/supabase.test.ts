import { describe, expect, it } from 'vitest'
import { isRetryable } from './supabase'

describe('isRetryable', () => {
  it('retries lost lock races (serialization failure, deadlock)', () => {
    expect(isRetryable({ code: '40001', message: 'could not serialize access' })).toBe(true)
    expect(isRetryable({ code: '40P01', message: 'deadlock detected' })).toBe(true)
  })
  it('retries network failures', () => {
    expect(isRetryable({ message: 'TypeError: Load failed' })).toBe(true)
    expect(isRetryable({ message: 'Failed to fetch' })).toBe(true)
  })
  it('retries expired or missing logins instead of dropping the change', () => {
    expect(isRetryable({ code: 'PGRST301', message: 'JWT expired' })).toBe(true)
    expect(isRetryable({ code: 'PGRST303', message: 'JWT expired' })).toBe(true)
    expect(isRetryable({ code: '401', message: 'Invalid token' })).toBe(true)
  })
  it('does not retry real refusals from the database', () => {
    expect(isRetryable({ code: '42501', message: 'new row violates row-level security policy' })).toBe(false)
    expect(isRetryable({ code: '23505', message: 'duplicate key value' })).toBe(false)
    expect(isRetryable({ code: 'PGRST204', message: 'column not found' })).toBe(false)
  })
  it('treats no error as nothing to retry', () => {
    expect(isRetryable(null)).toBe(false)
  })
})
