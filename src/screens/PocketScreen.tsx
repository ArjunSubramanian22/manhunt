import { useEffect } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { Countdown } from '@/components/Countdown'
import { Banner, Button } from '@/components/ui'
import { useGameStore } from '@/store/game'
import { colors, display, roleColor } from '@/theme'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export function PocketScreen({ onMap, onPause }: { onMap: () => void; onPause: () => void }) {
  const insets = useSafeAreaInsets()
  const state = useGameStore((store) => store.state)
  const offsetMs = useGameStore((store) => store.offsetMs)
  const refresh = useGameStore((store) => store.refresh)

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
  const proximity = state.me.proximity
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20 }]}>
      <Text style={[display, { color: roleColor(state.me.role), letterSpacing: 3 }]}>{state.me.role.toUpperCase()}</Text>
      <Countdown
        endsAt={state.game.phaseEndsAt}
        frozen={state.game.timerFrozen}
        frozenMs={state.game.remainingMs}
        offsetMs={offsetMs}
        color={colors.text}
        style={{ fontSize: 92 }}
        onElapsed={() => void refresh()}
      />
      <Text style={styles.copy}>
        {proximity === 'danger'
          ? 'DANGER. A hunter is within 25 meters.'
          : proximity === 'warning'
            ? 'WARNING. A hunter is within 50 meters.'
            : proximity === 'near'
              ? 'A hunter is within 80 meters.'
              : proximity === 'safe'
                ? 'No hunter is inside 80 meters.'
                : 'Hunter distance is unknown.'}
      </Text>
      <Banner
        tone="info"
        text={
          Platform.OS === 'web'
            ? 'Keep this page open and the phone unlocked. A browser cannot promise background GPS or vibration after the screen locks.'
            : 'You can lock the phone if background location is allowed. Alerts depend on the operating system and are not guaranteed.'
        }
      />
      <Button label="Return to map" onPress={onMap} />
      <Button label="Safety pause" tone="jail" onPress={onPause} />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#05070A', paddingHorizontal: 22, gap: 18, justifyContent: 'center' },
  copy: { color: colors.text, fontSize: 22, lineHeight: 30 },
})
