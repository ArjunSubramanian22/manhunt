import * as Location from 'expo-location'
import { huntLocation } from './controller.native'
import { attachGameTracking } from './gameBridge'
import type { BackgroundPermission, Fix, ForegroundPermission } from './types'

function mapLevel(level: 'granted' | 'denied' | 'undetermined'): ForegroundPermission {
  if (level === 'granted') return 'granted'
  if (level === 'undetermined') return 'unknown'
  return 'denied'
}

export async function foregroundPermission(): Promise<ForegroundPermission> {
  const snapshot = await huntLocation.service.checkPermissions()
  return mapLevel(snapshot.foreground)
}

export async function backgroundPermission(): Promise<BackgroundPermission> {
  const snapshot = await huntLocation.service.checkPermissions()
  return mapLevel(snapshot.background)
}

export async function ensureForeground(): Promise<ForegroundPermission> {
  const snapshot = await huntLocation.service.requestPermissions('foreground')
  return mapLevel(snapshot.foreground)
}

export async function ensureBackground(): Promise<BackgroundPermission> {
  const snapshot = await huntLocation.service.requestPermissions('background')
  return mapLevel(snapshot.background)
}

export async function startTracking(code: string, onFix: (fix: Fix) => void): Promise<() => void> {
  return attachGameTracking(huntLocation.service, code, onFix)
}

export async function readCurrentFix(): Promise<Fix | null> {
  const permission = await ensureForeground()
  if (permission !== 'granted') return null
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation })
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy ?? 999,
    timestamp: position.timestamp,
  }
}

export async function stopTracking() {
  await huntLocation.service.stop('left-game')
}

export async function reconcileTracking() {
  await huntLocation.service.reconcileOnLaunch()
}
