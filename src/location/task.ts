import * as Location from 'expo-location'
import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { getSupabase } from '@/lib/supabase'
import { kv } from '@/storage/kv'

export const LOCATION_TASK = 'HUNT_LOCATION'
const ACTIVE_CODE = 'hunt.activeCode'
let lastAlertAt = 0

async function notify(title: string, body: string) {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: true },
      trigger: null,
    })
  } catch {
    // Notification permission or delivery can fail. Gameplay does not depend on it.
  }
}

TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return
  const locations = (data as { locations?: Location.LocationObject[] }).locations
  const latest = locations?.[locations.length - 1]
  if (!latest) return
  const code = await kv.getItem(ACTIVE_CODE)
  if (!code) return
  try {
    await getSupabase().rpc('update_location', {
      p_code: code,
      p_lat: latest.coords.latitude,
      p_lng: latest.coords.longitude,
      p_accuracy: latest.coords.accuracy ?? 999,
      p_recorded_at: new Date(latest.timestamp).toISOString(),
    })
  } catch {
    return
  }

  if (Date.now() - lastAlertAt < 15000) return
  lastAlertAt = Date.now()
  try {
    const { data: state } = await getSupabase().rpc('get_game_state', { p_code: code })
    const me = state?.me
    if (!me) return
    if (me.proximity === 'danger') {
      await notify('Hunter very close', 'A hunter is inside 25 meters. This is a distance band, not a direction.')
    } else if (me.proximity === 'warning') {
      await notify('Hunter nearby', 'A hunter is inside 50 meters.')
    }
    const incoming = Array.isArray(state.pendingTags)
      ? state.pendingTags.find(
          (tag: { runnerMemberId?: string; status?: string; hunterNickname?: string }) =>
            tag.runnerMemberId === me.memberId && tag.status === 'pending',
        )
      : null
    if (incoming?.hunterNickname) {
      await notify('You were tagged', `${incoming.hunterNickname} says they tagged you. Open HUNT to confirm or dispute.`)
    }
    if (state.game?.phase === 'paused' && state.game?.pausedByNickname) {
      await notify('Game paused', `${state.game.pausedByNickname} paused the hunt.`)
    }
  } catch {
    // Alerts are best-effort. The next location fix tries again.
  }
})
