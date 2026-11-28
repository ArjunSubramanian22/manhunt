import { getGameState } from '@/api/game'
import { supabaseAnonKey, supabaseUrl } from '@/env'
import { getSupabase } from '@/lib/supabase'
import type { LocationTrackingService } from '@/services/location/service'
import type {
  LocationSubmitRequest,
  LocationSubmitResult,
  LocationTransport,
  StartTrackingInput,
  TokenRefresher,
} from '@/services/location/types'
import type { Fix } from './types'

/** Uploads about every 4 seconds, inside the server's freshness window and under its 40 writes/minute cap. */
export const gameLocationPolicy = {
  maxAccuracyMeters: 50,
  movingDistanceMeters: 8,
  movingTimeIntervalMs: 4000,
  stationaryHeartbeatMs: 4000,
}

const fixListeners = new Set<(fix: Fix) => void>()

export function subscribeGameFix(listener: (fix: Fix) => void) {
  fixListeners.add(listener)
  return () => {
    fixListeners.delete(listener)
  }
}

function emitFix(request: LocationSubmitRequest) {
  const timestamp = Date.parse(request.body.recordedAt)
  const fix: Fix = {
    latitude: request.body.latitude,
    longitude: request.body.longitude,
    accuracy: request.body.accuracyMeters,
    timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
  }
  for (const listener of fixListeners) listener(fix)
}

export function createGameTransport(): LocationTransport {
  return {
    async submit(request): Promise<LocationSubmitResult> {
      emitFix(request)
      if (!supabaseUrl || !supabaseAnonKey) return { ok: false, status: 0, retryable: true }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), request.timeoutMs)
      try {
        const response = await fetch(`${supabaseUrl}/rest/v1/rpc/update_location`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'content-type': 'application/json',
            apikey: supabaseAnonKey,
            authorization: `Bearer ${request.accessToken}`,
          },
          body: JSON.stringify({
            p_code: request.body.gameId,
            p_lat: request.body.latitude,
            p_lng: request.body.longitude,
            p_accuracy: request.body.accuracyMeters,
            p_recorded_at: request.body.recordedAt,
          }),
        })
        if (response.ok) return { ok: true, status: response.status, retryable: false }
        const text = (await response.text()).toLowerCase()
        if (response.status === 401 || text.includes('jwt') || text.includes('sign in')) {
          return { ok: false, status: 401, retryable: false, unauthorized: true }
        }
        if (
          response.status === 410 ||
          text.includes('this game is over') ||
          text.includes('not in this game') ||
          text.includes('no game found')
        ) {
          return { ok: false, status: 410, retryable: false, leaseExpired: true }
        }
        const retryable =
          response.status === 408 ||
          response.status === 429 ||
          response.status >= 500 ||
          response.status === 0 ||
          text.includes('deadlock')
        return { ok: false, status: response.status, retryable }
      } catch {
        return { ok: false, status: 0, retryable: true }
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

export function createSupabaseTokenRefresher(): TokenRefresher {
  return {
    async refresh(session) {
      const supabase = getSupabase()
      const refreshed = await supabase.auth.refreshSession(
        session.refreshToken ? { refresh_token: session.refreshToken } : undefined,
      )
      const next = refreshed.data.session
      if (refreshed.error || !next?.access_token || !next.user) {
        throw refreshed.error ?? new Error('Session refresh failed')
      }
      return {
        userId: next.user.id,
        accessToken: next.access_token,
        refreshToken: next.refresh_token,
        accessTokenExpiresAtMs: next.expires_at ? next.expires_at * 1000 : undefined,
        tokenType: 'Bearer',
      }
    },
  }
}

export async function gameTrackingInput(code: string): Promise<Omit<StartTrackingInput, 'mode'>> {
  const supabase = getSupabase()
  const { data } = await supabase.auth.getSession()
  const session = data.session
  if (!session?.access_token || !session.user) {
    throw new Error('Sign in before sharing location.')
  }
  const state = await getGameState(code)
  const now = Date.now()
  return {
    session: {
      userId: session.user.id,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      accessTokenExpiresAtMs: session.expires_at ? session.expires_at * 1000 : undefined,
      tokenType: 'Bearer',
    },
    lease: {
      leaseId: `${code}:${state.me.memberId}`,
      gameId: code,
      playerId: state.me.memberId,
      issuedAtMs: now,
      expiresAtMs: now + 4 * 60 * 60 * 1000,
    },
    endpoint: {
      submitUrl: `${supabaseUrl}/rest/v1/rpc/update_location`,
      extraHeaders: { apikey: supabaseAnonKey },
    },
  }
}

export async function attachGameTracking(
  service: LocationTrackingService,
  code: string,
  onFix: (fix: Fix) => void,
): Promise<() => void> {
  const unsubscribe = subscribeGameFix(onFix)
  try {
    const permissions = await service.checkPermissions()
    const input = await gameTrackingInput(code)
    await service.start({
      ...input,
      mode: permissions.canTrackInBackground ? 'background' : 'foreground',
    })
    return unsubscribe
  } catch (error) {
    unsubscribe()
    throw error
  }
}
