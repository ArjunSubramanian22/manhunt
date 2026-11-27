import { getGameState, updateLocation } from '@/api/game'
import type { BackgroundPermission, Fix, ForegroundPermission } from './types'

const ACTIVE_CODE = 'hunt.activeCode'

export async function foregroundPermission(): Promise<ForegroundPermission> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return 'denied'
  return 'unknown'
}

export async function backgroundPermission(): Promise<BackgroundPermission> {
  return 'unsupported'
}

export async function ensureForeground(): Promise<ForegroundPermission> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return 'denied'
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      () => resolve('granted'),
      () => resolve('denied'),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 },
    )
  })
}

export async function ensureBackground(): Promise<BackgroundPermission> {
  return 'unsupported'
}

export async function startTracking(code: string, onFix: (fix: Fix) => void): Promise<() => void> {
  if (typeof localStorage !== 'undefined') localStorage.setItem(ACTIVE_CODE, code)
  let latest: Fix | null = null
  const watch = navigator.geolocation.watchPosition(
    (position) => {
      latest = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy ?? 999,
        timestamp: position.timestamp,
      }
      onFix(latest)
    },
    () => undefined,
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 12000 },
  )
  const timer = setInterval(() => {
    if (!latest) return
    void updateLocation(code, latest.latitude, latest.longitude, latest.accuracy, new Date(latest.timestamp).toISOString()).catch(
      () => undefined,
    )
  }, 5000)
  return () => {
    navigator.geolocation.clearWatch(watch)
    clearInterval(timer)
    if (typeof localStorage !== 'undefined') localStorage.removeItem(ACTIVE_CODE)
  }
}

export function readCurrentFix(): Promise<import('./types').Fix | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy ?? 999,
          timestamp: position.timestamp,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 },
    )
  })
}

export async function stopTracking() {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(ACTIVE_CODE)
}

export async function refreshState(code: string) {
  return getGameState(code)
}
