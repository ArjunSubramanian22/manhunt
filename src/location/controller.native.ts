import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Location from 'expo-location'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import * as TaskManager from 'expo-task-manager'
import { Platform } from 'react-native'
import { createHuntLocation, type ExpoLocationLike, type ExpoNotificationsLike, type SecureStoreLike } from '@/services/location'
import { createGameTransport, createSupabaseTokenRefresher, gameLocationPolicy } from './gameBridge'

const stateStore = {
  getItem: (key: string) => AsyncStorage.getItem(key),
  setItem: (key: string, value: string) => AsyncStorage.setItem(key, value),
  deleteItem: (key: string) => AsyncStorage.removeItem(key),
}

const secureStore: SecureStoreLike = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value, options) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible:
        (options?.keychainAccessible as unknown as SecureStore.KeychainAccessibilityConstant | undefined) ??
        SecureStore.AFTER_FIRST_UNLOCK,
    }),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
  AFTER_FIRST_UNLOCK: SecureStore.AFTER_FIRST_UNLOCK as unknown as string,
}

const location: ExpoLocationLike = {
  hasServicesEnabledAsync: () => Location.hasServicesEnabledAsync(),
  getForegroundPermissionsAsync: () => Location.getForegroundPermissionsAsync(),
  requestForegroundPermissionsAsync: () => Location.requestForegroundPermissionsAsync(),
  getBackgroundPermissionsAsync: () => Location.getBackgroundPermissionsAsync(),
  requestBackgroundPermissionsAsync: () => Location.requestBackgroundPermissionsAsync(),
  startLocationUpdatesAsync: (taskName, options) =>
    Location.startLocationUpdatesAsync(taskName, options as Location.LocationTaskOptions),
  stopLocationUpdatesAsync: (taskName) => Location.stopLocationUpdatesAsync(taskName),
  hasStartedLocationUpdatesAsync: (taskName) => Location.hasStartedLocationUpdatesAsync(taskName),
  watchPositionAsync: (options, callback) => Location.watchPositionAsync(options, callback),
}

export const huntLocation = createHuntLocation({
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  location,
  taskManager: TaskManager,
  secureStore,
  notifications: Notifications as ExpoNotificationsLike,
  stateStore,
  transport: createGameTransport(),
  tokenRefresher: createSupabaseTokenRefresher(),
  policy: gameLocationPolicy,
})

huntLocation.installBackgroundTask()
