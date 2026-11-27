import * as Location from 'expo-location'
import * as Notifications from 'expo-notifications'
import { updateLocation } from '@/api/game'
import { kv } from '@/storage/kv'
import { LOCATION_TASK } from './task'
import type { BackgroundPermission, Fix, ForegroundPermission } from './types'

const ACTIVE_CODE = 'hunt.activeCode'

function mapForeground(status: Location.PermissionStatus): ForegroundPermission {
  return status === Location.PermissionStatus.GRANTED ? 'granted' : 'denied'
}

export async function foregroundPermission(): Promise<ForegroundPermission> {
  const current = await Location.getForegroundPermissionsAsync()
  if (current.status === Location.PermissionStatus.UNDETERMINED) return 'unknown'
  return mapForeground(current.status)
}

export async function backgroundPermission(): Promise<BackgroundPermission> {
  const current = await Location.getBackgroundPermissionsAsync()
  if (current.status === Location.PermissionStatus.UNDETERMINED) return 'unknown'
  return current.status === Location.PermissionStatus.GRANTED ? 'granted' : 'denied'
}

export async function ensureForeground(): Promise<ForegroundPermission> {
  const current = await Location.getForegroundPermissionsAsync()
  if (current.status === Location.PermissionStatus.GRANTED) return 'granted'
  const next = await Location.requestForegroundPermissionsAsync()
  return mapForeground(next.status)
}

export async function ensureBackground(): Promise<BackgroundPermission> {
  const foreground = await ensureForeground()
  if (foreground !== 'granted') return 'denied'
  const current = await Location.getBackgroundPermissionsAsync()
  if (current.status === Location.PermissionStatus.GRANTED) return 'granted'
  const next = await Location.requestBackgroundPermissionsAsync()
  return next.status === Location.PermissionStatus.GRANTED ? 'granted' : 'denied'
}

export async function startTracking(code: string, onFix: (fix: Fix) => void): Promise<() => void> {
  await kv.setItem(ACTIVE_CODE, code)
  const permission = await Notifications.getPermissionsAsync()
  if (!permission.granted) await Notifications.requestPermissionsAsync()

  let latest: Fix | null = null
  const subscription = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 3 },
    (position) => {
      latest = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy ?? 999,
        timestamp: position.timestamp,
      }
      onFix(latest)
    },
  )

  const timer = setInterval(() => {
    if (!latest) return
    void updateLocation(code, latest.latitude, latest.longitude, latest.accuracy, new Date(latest.timestamp).toISOString()).catch(
      () => undefined,
    )
  }, 5000)

  const background = await backgroundPermission()
  if (background === 'granted') {
    const started = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)
    if (!started) {
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 5000,
        distanceInterval: 5,
        showsBackgroundLocationIndicator: true,
        pausesUpdatesAutomatically: false,
        activityType: Location.ActivityType.Fitness,
        foregroundService: {
          notificationTitle: 'HUNT is sharing your location',
          notificationBody: 'Location stays on while you are in a game, including Pocket Mode.',
          notificationColor: '#FF6534',
        },
      })
    }
  }

  return () => {
    subscription.remove()
    clearInterval(timer)
    void stopTracking()
  }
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
  await kv.removeItem(ACTIVE_CODE)
  const started = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)
  if (started) await Location.stopLocationUpdatesAsync(LOCATION_TASK)
}
