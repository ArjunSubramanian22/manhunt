import { describe, expect, it } from 'vitest'
import { shouldAcceptState } from './stateOrder'

describe('game state ordering', () => {
  it('drops a response from another room', () => {
    expect(shouldAcceptState(null, { code: 'AAAAAA', serverNow: '2026-06-01T00:00:02Z' }, 'BBBBBB')).toBe(false)
  })

  it('drops an older snapshot after a newer one', () => {
    const current = { code: 'AAAAAA', serverNow: '2026-06-01T00:00:05Z' }
    expect(shouldAcceptState(current, { code: 'AAAAAA', serverNow: '2026-06-01T00:00:04Z' }, 'AAAAAA')).toBe(false)
    expect(shouldAcceptState(current, { code: 'AAAAAA', serverNow: '2026-06-01T00:00:05Z' }, 'AAAAAA')).toBe(true)
    expect(shouldAcceptState(current, { code: 'AAAAAA', serverNow: '2026-06-01T00:00:06Z' }, 'AAAAAA')).toBe(true)
  })

  it('accepts the first snapshot for the active room', () => {
    expect(shouldAcceptState(null, { code: 'AAAAAA', serverNow: '2026-06-01T00:00:01Z' }, 'AAAAAA')).toBe(true)
  })
})
