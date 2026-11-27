import { huntLocation } from './controller.web'
import { attachGameTracking } from './gameBridge'
import type { BackgroundPermission, Fix, ForegroundPermission } from './types'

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
  return attachGameTracking(huntLocation.service, code, onFix)
}

export function readCurrentFix(): Promise<Fix | null> {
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
  await huntLocation.service.stop('left-game')
}

export async function reconcileTracking() {
  await huntLocation.service.reconcileOnLaunch()
}
