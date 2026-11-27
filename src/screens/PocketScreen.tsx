import { useEffect, useState } from 'react'
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Countdown } from '@/components/Countdown'
import { Button } from '@/components/ui'
import type { Fix } from '@/location/types'
import type { Proximity } from '@/domain'
import { useGameStore } from '@/store/game'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, display, mono, roleColor } from '@/theme'

const proximityCopy: Record<Proximity, { label: string; detail: string; color: string }> = {
  danger: { label: 'DANGER', detail: 'A hunter is within 25 meters.', color: colors.hunter },
  warning: { label: 'WARNING', detail: 'A hunter is within 50 meters.', color: colors.jail },
  near: { label: 'NEAR', detail: 'A hunter is within 80 meters.', color: colors.text },
  safe: { label: 'SAFE', detail: 'No hunter is inside 80 meters.', color: colors.success },
  unknown: { label: 'UNKNOWN', detail: 'Hunter distance is unknown.', color: colors.muted },
}

export function PocketScreen({ fix, onMap, onPause }: { fix: Fix | null; onMap: () => void; onPause: () => void }) {
  const insets = useSafeAreaInsets()
  const { height, wide } = useViewport()
  const state = useGameStore((store) => store.state)
  const offsetMs = useGameStore((store) => store.offsetMs)
  const connected = useGameStore((store) => store.connected)
  const lastSyncAt = useGameStore((store) => store.lastSyncAt)
  const refresh = useGameStore((store) => store.refresh)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (Platform.OS === 'web') {
      let lock: Promise<WakeLockSentinel> | null = null
      const request = () => {
        if (navigator.wakeLock) lock = navigator.wakeLock.request('screen').catch(() => null as unknown as WakeLockSentinel)
      }
      request()
      const onVisible = () => {
        if (document.visibilityState === 'visible') request()
      }
      document.addEventListener('visibilitychange', onVisible)
      return () => {
        document.removeEventListener('visibilitychange', onVisible)
        void lock?.then((sentinel) => sentinel?.release()).catch(() => undefined)
      }
    }
    void deactivateKeepAwake()
    return () => {
      void activateKeepAwakeAsync()
    }
  }, [])

  if (!state) return null
  const band = proximityCopy[state.me.proximity]
  const age = fix ? Math.max(0, Math.round((now - fix.timestamp) / 1000)) : state.me.locationAgeSeconds
  const accuracy = fix?.accuracy ?? state.me.accuracyM
  const syncAge = lastSyncAt ? Math.round((now - lastSyncAt) / 1000) : null
  const live = connected && (syncAge ?? 99) < 12
  const short = height < 720

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={[styles.bar, { backgroundColor: band.color }]} />
      <ScrollView contentContainerStyle={[styles.content, !short && styles.spread]} keyboardShouldPersistTaps="handled">
        <Text style={[display, { color: roleColor(state.me.role), letterSpacing: 3, fontSize: 16 }]}>{state.me.role.toUpperCase()}</Text>
        <View style={styles.center}>
          <Text style={[display, styles.band, { color: band.color, fontSize: wide ? 92 : short ? 56 : 76 }]} maxFontSizeMultiplier={1.2}>
            {band.label}
          </Text>
          <Countdown
            endsAt={state.game.phaseEndsAt}
            frozen={state.game.timerFrozen}
            frozenMs={state.game.remainingMs}
            offsetMs={offsetMs}
            color={colors.text}
            style={{ fontSize: wide ? 72 : short ? 48 : 64 }}
            onElapsed={() => void refresh()}
          />
          <Text style={styles.detail}>{band.detail}</Text>
        </View>
        <View style={styles.bottom}>
          <Text style={[mono, styles.meta, age != null && age > 15 && { color: colors.jail }]}>
            {age == null ? 'NO LOCATION FIX' : `LOCATION ${age}s${accuracy != null && accuracy > 0 ? ` · ±${Math.round(accuracy)}m` : ''}${age > 15 ? ' · STALE' : ''}`}
          </Text>
          <Text style={[mono, styles.meta, { color: live ? colors.success : colors.jail }]}>{live ? 'LIVE' : 'RECONNECTING'}</Text>
          <Text style={styles.limit}>
            {Platform.OS === 'web'
              ? 'Keep this page open and the phone unlocked. A browser cannot promise background GPS or vibration after the screen locks.'
              : 'You can lock the phone if background location is allowed. Alerts depend on the operating system and are not guaranteed.'}
          </Text>
          <Button label="Return to map" size="lg" onPress={onMap} />
          <Button label="Safety pause" tone="jail" onPress={onPause} />
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#050607' },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, height: 6 },
  content: { flexGrow: 1, paddingHorizontal: 22, gap: 18 },
  spread: { justifyContent: 'space-between' },
  center: { gap: 8, paddingVertical: 12 },
  band: { letterSpacing: 1 },
  detail: { ...body, color: colors.text, fontSize: 20, lineHeight: 28 },
  bottom: { gap: 12 },
  meta: { color: colors.muted, fontSize: 13, letterSpacing: 1.1 },
  limit: { ...bodyMedium, color: colors.muted, fontSize: 14, lineHeight: 20 },
})
