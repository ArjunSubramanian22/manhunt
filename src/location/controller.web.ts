import { createHuntLocation } from '@/services/location'
import { createGameTransport, createSupabaseTokenRefresher, gameLocationPolicy } from './gameBridge'

export const huntLocation = createHuntLocation({
  platform: 'web',
  transport: createGameTransport(),
  tokenRefresher: createSupabaseTokenRefresher(),
  policy: gameLocationPolicy,
})
