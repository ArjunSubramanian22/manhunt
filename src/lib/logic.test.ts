import { describe, expect, it } from 'vitest'
import { circlePolygon, destinationPoint, haversineMeters } from './geo'
import { nextProximity } from './proximity'
import { formatClock, remainingMs, serverOffsetMs } from './time'

describe('distance', () => {
  it('measures about 111.2 km per degree of latitude', () => {
    const meters = haversineMeters(0, 0, 1, 0)
    expect(meters).toBeGreaterThan(110_500)
    expect(meters).toBeLessThan(111_500)
  })

  it('keeps an offset point on the requested circle', () => {
    const origin = { lat: 42, lng: -88 }
    const moved = destinationPoint(origin.lat, origin.lng, 35, 90)
    expect(haversineMeters(origin.lat, origin.lng, moved.lat, moved.lng)).toBeCloseTo(35, 0)
  })

  it('closes a boundary ring', () => {
    const ring = circlePolygon(42, -88, 200, 16)
    expect(ring[0]).toEqual(ring[ring.length - 1])
    for (const [lng, lat] of ring) {
      expect(haversineMeters(42, -88, lat, lng)).toBeCloseTo(200, 0)
    }
  })
})

describe('countdown', () => {
  it('derives remaining time from the server clock', () => {
    const offset = serverOffsetMs('2026-06-01T12:00:05.000Z', Date.parse('2026-06-01T12:00:00.000Z'))
    expect(offset).toBe(5000)
    expect(
      remainingMs({
        endsAt: '2026-06-01T12:01:00.000Z',
        frozen: false,
        frozenRemainingMs: 0,
        offsetMs: offset,
        clientNowMs: Date.parse('2026-06-01T12:00:10.000Z'),
      }),
    ).toBe(45_000)
  })

  it('freezes a paused clock', () => {
    expect(
      remainingMs({
        endsAt: null,
        frozen: true,
        frozenRemainingMs: 12_000,
        offsetMs: 0,
        clientNowMs: Date.now(),
      }),
    ).toBe(12_000)
    expect(formatClock(90_000)).toBe('01:30')
    expect(formatClock(0)).toBe('00:00')
  })
})

describe('proximity hysteresis', () => {
  it('escalates immediately and de-escalates with a margin', () => {
    expect(nextProximity('safe', 20, true)).toBe('danger')
    expect(nextProximity('danger', 30, true)).toBe('danger')
    expect(nextProximity('danger', 45, true)).toBe('warning')
    expect(nextProximity('near', 85, true)).toBe('near')
    expect(nextProximity('near', 100, true)).toBe('safe')
    expect(nextProximity('danger', null, false)).toBe('unknown')
  })
})
