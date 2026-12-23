import { describe, expect, it } from 'vitest'
import { isOnline, relativeTime } from './format'

describe('isOnline', () => {
  it('true when seen within 10 minutes', () => {
    expect(isOnline(new Date(Date.now() - 5 * 60_000).toISOString())).toBe(true)
  })
  it('false when never seen or stale', () => {
    expect(isOnline(null)).toBe(false)
    expect(isOnline(new Date(Date.now() - 60 * 60_000).toISOString())).toBe(false)
  })
})

describe('relativeTime', () => {
  it('handles null and recent times', () => {
    expect(relativeTime(null)).toBe('Never')
    expect(relativeTime(new Date(Date.now() - 30_000).toISOString())).toBe('just now')
    expect(relativeTime(new Date(Date.now() - 5 * 60_000).toISOString())).toBe('5m ago')
  })
})
