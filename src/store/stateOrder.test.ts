import { describe, expect, it } from 'vitest'
import { shouldAcceptState, shouldReplaceScheduledRefresh } from './stateOrder'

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

describe('refresh scheduling', () => {
  it('does not postpone a refresh that is already due sooner', () => {
    expect(shouldReplaceScheduledRefresh(true, 1_000, 2_000, 500)).toBe(false)
  })

  it('pulls an existing refresh earlier', () => {
    expect(shouldReplaceScheduledRefresh(true, 2_000, 800, 500)).toBe(true)
  })

  it('schedules the next poll after the current timer has fired', () => {
    expect(shouldReplaceScheduledRefresh(true, 1_000, 5_000, 1_000)).toBe(true)
    expect(shouldReplaceScheduledRefresh(false, 0, 4_000, 1_000)).toBe(true)
  })
})
