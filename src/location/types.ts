export type Fix = {
  latitude: number
  longitude: number
  accuracy: number
  timestamp: number
}

export type ForegroundPermission = 'unknown' | 'granted' | 'denied'
export type BackgroundPermission = 'unknown' | 'granted' | 'denied' | 'unsupported'
