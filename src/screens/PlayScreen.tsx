import { useEffect, useRef, useState } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GameError, endGame, leaveGame, pauseGame, requestTag, resolveTag, resumeGame } from '@/api/game'
import { Countdown } from '@/components/Countdown'
import { Banner, Button, Sheet } from '@/components/ui'
import { GameMap } from '@/maps/GameMap'
import { playAlert } from '@/lib/audio'
import { fieldMarkers, infectionProgress, PROXIMITY_COPY } from '@/lib/field'
import { createClientId } from '@/lib/id'
import type { Fix } from '@/location/types'
import type { GameState } from '@/domain'
import { useGameStore } from '@/store/game'
import { usePreferences } from '@/store/preferences'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, display, hairline, mono, roleColor } from '@/theme'

export function PlayScreen({ fix, onPocket }: { fix: Fix | null; onPocket: () => void }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { wide } = useViewport()
  const reduced = usePrefersReducedMotion()
  const state = useGameStore((store) => store.state)
  const offsetMs = useGameStore((store) => store.offsetMs)
  const connected = useGameStore((store) => store.connected)
  const lastSyncAt = useGameStore((store) => store.lastSyncAt)
  const storeError = useGameStore((store) => store.error)
  const refresh = useGameStore((store) => store.refresh)
  const apply = useGameStore((store) => store.apply)
  const sound = usePreferences((store) => store.sound)
  const [focus, setFocus] = useState(1)
  const [tagOpen, setTagOpen] = useState(false)
  const [tagBusy, setTagBusy] = useState(false)
  const [menu, setMenu] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dockHeight, setDockHeight] = useState(148)
  const [showRole, setShowRole] = useState(() => useGameStore.getState().state?.game.phase === 'head_start')
  const [reveal] = useState(() => new Animated.Value(0))
  const previous = useRef<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!showRole) return
    if (reduced) reveal.setValue(1)
    else Animated.timing(reveal, { toValue: 1, duration: 220, useNativeDriver: false }).start()
    const id = setTimeout(() => setShowRole(false), reduced ? 700 : 1700)
    return () => clearTimeout(id)
  }, [showRole, reduced, reveal])

  useEffect(() => {
    const proximity = state?.me.proximity
    if (!proximity) return
    const before = previous.current
    previous.current = proximity
    if (!sound || !before || before === proximity) return
    if (proximity === 'danger' || proximity === 'warning') void playAlert(proximity)
  }, [state?.me.proximity, sound])

  if (!state) return null
  const accent = roleColor(state.me.role)
  const reviews = state.pendingTags.filter((tag) => state.me.isHost || state.me.role === 'referee')
  const age = fix ? Math.max(0, Math.round((now - fix.timestamp) / 1000)) : state.me.locationAgeSeconds
  const accuracy = fix?.accuracy ?? state.me.accuracyM
  const syncAge = lastSyncAt ? Math.round((now - lastSyncAt) / 1000) : null
  const live = connected && (syncAge ?? 99) < 12
  const staleFix = age == null || age > 15 || (accuracy != null && accuracy > 50)
  const mePoint = fix
    ? { latitude: fix.latitude, longitude: fix.longitude, color: colors.mapYou, accuracy: fix.accuracy }
    : state.me.myLat != null && state.me.myLng != null
      ? { latitude: state.me.myLat, longitude: state.me.myLng, color: colors.mapYou, accuracy: state.me.accuracyM ?? undefined }
      : null

  async function act(action: () => Promise<typeof state>) {
    setError(null)
    try {
      const next = await action()
      if (next) apply(next)
    } catch (caught) {
      setError(caught instanceof GameError ? caught.message : 'Try again')
    }
  }

  const paused = state.game.phase === 'paused'
  const canResume = paused && (state.me.isHost || state.me.role === 'referee')
  const task = objective(state)
  const progress = infectionProgress(state)
  const band = PROXIMITY_COPY[state.me.proximity]
  const offline = state.members.filter((member) => !member.connected).length

  return (
    <View style={styles.fill}>
      <GameMap
        center={{ latitude: state.game.centerLat, longitude: state.game.centerLng }}
        radiusM={state.game.radiusM}
        me={mePoint}
        teammates={fieldMarkers(state)}
        focusToken={focus}
        controlAnchor="bottom"
        chromeInsetTop={insets.top + 8}
        chromeInsetBottom={dockHeight}
        onRecenter={() => setFocus((value) => value + 1)}
      />
      <View pointerEvents="box-none" style={styles.hudLayer}>
        <View style={[styles.hud, { marginTop: insets.top + 8, maxWidth: wide ? 360 : undefined }]}>
          <View style={[styles.roleBar, { backgroundColor: accent }]} />
          <View style={styles.hudBody}>
            <View style={styles.hudTop}>
              <Text style={[display, { color: accent, letterSpacing: 1.4, fontSize: 16 }]}>{state.me.role.toUpperCase()}</Text>
              <Text style={[mono, { color: live ? colors.success : colors.jail, fontSize: 12, letterSpacing: 1 }]}>{live ? 'LIVE' : 'RECONNECTING'}</Text>
            </View>
            <Text style={[mono, styles.phase]}>
              {state.game.phase === 'head_start' ? 'HEAD START' : paused ? 'PAUSED' : 'TIME LEFT'}
            </Text>
            <Countdown
              endsAt={state.game.phaseEndsAt}
              frozen={state.game.timerFrozen}
              frozenMs={state.game.remainingMs}
              offsetMs={offsetMs}
              color={colors.text}
              style={{ fontSize: wide ? 56 : 40 }}
              onElapsed={() => void refresh()}
            />
            <Text style={[mono, styles.meta]}>
              {state.stats.hunters} HUNTERS · {state.stats.survivingRunners} RUNNERS
              {offline > 0 ? ` · ${offline} OFFLINE` : ''}
            </Text>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progress.ratio * 100)}%` }]} />
            </View>
            <Text style={[mono, styles.meta]}>{progress.converted} OF {progress.original} INFECTED</Text>
            <Text style={[bodyMedium, styles.task]}>{task}</Text>
            <Text style={[mono, styles.meta, staleFix && { color: colors.jail }]}>
              GPS {age == null ? '—' : `${age}s`}
              {accuracy != null && accuracy > 0 ? ` ±${Math.round(accuracy)}m` : ''}
              {staleFix ? ' STALE' : ''}
              {syncAge != null && syncAge > 8 ? ' · SYNC LATE' : ''}
            </Text>
          </View>
        </View>
        {state.me.role === 'runner' && state.game.phase !== 'head_start' ? (
          <View
            style={[styles.danger, { backgroundColor: bandColor(band.tone) }]}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            <Text style={[display, styles.dangerTitle, band.tone === 'critical' && { color: colors.text }]}>{band.label}</Text>
            <Text style={[styles.dangerBody, band.tone === 'critical' && { color: colors.text }]}>{band.detail}</Text>
          </View>
        ) : null}
        <View style={[styles.alerts, { maxWidth: wide ? 420 : undefined }]}>
          {paused ? <Banner tone="warn" text={`Paused by ${state.game.pausedByNickname ?? 'a player'}. ${state.game.pauseReason === 'safety' ? 'Safety pause' : (state.game.pauseReason ?? 'Safety')}.`} /> : null}
          {state.me.outsideBoundary ? <Banner tone="warn" text={`Outside the boundary. Return within ${state.me.graceRemainingSeconds}s. This does not eliminate you.`} /> : null}
          {error ? <Banner text={error} /> : null}
          {!live && storeError ? <Banner tone="info" text={storeError} /> : null}
          {reviews.length > 0 ? (
            <Pressable accessibilityRole="button" onPress={() => setMenu(true)}>
              <Banner tone="info" text={`${reviews.length} tag ${reviews.length === 1 ? 'review' : 'reviews'} waiting. Open match controls.`} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {showRole ? (
        <Animated.View pointerEvents="none" style={[styles.reveal, { opacity: reveal }]}>
          <Text style={[mono, styles.phase]}>YOUR ROLE</Text>
          <Text style={[display, { color: accent, fontSize: wide ? 72 : 56 }]}>{state.me.role.toUpperCase()}</Text>
          <Text style={styles.revealTask}>{task}</Text>
        </Animated.View>
      ) : null}
      <View
        style={[styles.dock, { paddingBottom: insets.bottom + 10, borderTopColor: accent }]}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.height)
          setDockHeight((current) => (Math.abs(current - next) > 2 ? next : current))
        }}
      >
        {state.me.role === 'hunter' && state.game.phase === 'active' ? (
          <Button label={tagBusy ? 'Sending tag' : 'Tag player'} tone="hunter" size="lg" onPress={() => setTagOpen(true)} disabled={tagBusy} />
        ) : null}
        {state.me.tagCooldownSeconds > 0 && state.me.role === 'hunter' ? (
          <Text style={[mono, styles.cooldown]}>TAG IN {state.me.tagCooldownSeconds}s</Text>
        ) : null}
        <View style={styles.row}>
          <Button label="Pocket" tone="secondary" onPress={onPocket} style={styles.flex} />
          {canResume ? (
            <Button label="Resume" onPress={() => void act(() => resumeGame(state.game.code))} style={styles.flex} />
          ) : paused ? (
            <Button label="Paused" tone="jail" disabled onPress={() => undefined} style={styles.flex} />
          ) : (
            <Button label="Pause" tone="jail" onPress={() => void act(() => pauseGame(state.game.code, 'safety'))} style={styles.flex} />
          )}
          <Button label="Leave" tone="ghost" onPress={() => setMenu(true)} style={styles.flex} />
        </View>
      </View>
      <Sheet visible={tagOpen} title="Tag a runner" onClose={() => { if (!tagBusy) setTagOpen(false) }}>
        <View style={styles.stack}>
          {error ? <Text style={styles.copy}>{error}</Text> : null}
          {state.tagTargets.length === 0 ? (
            <Text style={styles.copy}>No runner is close enough for GPS to corroborate a tag. Move closer, then try again.</Text>
          ) : (
            state.tagTargets.map((target) => (
              <Button
                key={target.memberId}
                label={`${target.nickname} · ${target.band}`}
                tone="hunter"
                disabled={tagBusy}
                onPress={() => {
                  if (tagBusy) return
                  setTagBusy(true)
                  const key = createClientId()
                  void act(async () => {
                    const next = await requestTag(state.game.code, target.memberId, key)
                    setTagOpen(false)
                    return next
                  }).finally(() => setTagBusy(false))
                }}
              />
            ))
          )}
        </View>
      </Sheet>
      <Sheet visible={menu} title="Match" onClose={() => setMenu(false)}>
        <View style={styles.stack}>
          <Text style={styles.copy}>Safety pause stops everyone. Leave removes only you.</Text>
          <Button
            label="Leave game"
            tone="ghost"
            onPress={() =>
              void leaveGame(state.game.code)
                .then(() => router.replace('/'))
                .catch((caught) => setError(caught instanceof Error ? caught.message : 'Could not leave'))
            }
          />
          {!paused ? <Button label="Safety pause" tone="jail" onPress={() => void act(() => pauseGame(state.game.code, 'safety'))} /> : null}
          {canResume ? <Button label="Resume" onPress={() => void act(() => resumeGame(state.game.code))} /> : null}
          {reviews.map((tag) => (
            <View key={tag.id} style={styles.stack}>
              <Text style={styles.copy}>
                {tag.hunterNickname} → {tag.runnerNickname} ({tag.status})
              </Text>
              {state.me.isHost || state.me.role === 'referee' ? (
                <View style={styles.row}>
                  <Button label="Confirm" onPress={() => void act(() => resolveTag(state.game.code, tag.id, 'confirm'))} style={styles.flex} />
                  <Button label="Reject" tone="ghost" onPress={() => void act(() => resolveTag(state.game.code, tag.id, 'reject'))} style={styles.flex} />
                </View>
              ) : null}
            </View>
          ))}
          {state.me.isHost || state.me.role === 'referee' ? (
            <Button label="End game" tone="hunter" onPress={() => void act(() => endGame(state.game.code)).then(() => setMenu(false))} />
          ) : null}
        </View>
      </Sheet>
    </View>
  )
}

function bandColor(tone: (typeof PROXIMITY_COPY)[keyof typeof PROXIMITY_COPY]['tone']) {
  if (tone === 'critical') return '#8E1028'
  if (tone === 'danger') return colors.hunter
  if (tone === 'near') return colors.jail
  if (tone === 'safe') return colors.success
  return colors.surface
}

function objective(state: GameState) {
  const { role, status } = state.me
  const phase = state.game.phase
  if (phase === 'paused') return 'Hold still. The match is paused.'
  if (status === 'eliminated') return 'You are out of this match.'
  if (role === 'hunter' && phase === 'head_start') return 'Hold position. Runner locations open when the head start ends.'
  if (role === 'hunter') return 'Tag a runner by hand. GPS only checks that you are close enough to ask.'
  if (role === 'runner' && phase === 'head_start') return 'Move now. Hunters cannot see you yet.'
  if (role === 'runner') return 'Stay human until time runs out. You will not see the hunters.'
  if (role === 'referee') return 'Watch the field and resolve tag disputes.'
  return 'Stay inside the boundary.'
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.mapPaper },
  hudLayer: { position: 'absolute', top: 0, left: 0, right: 0, gap: 8 },
  hud: {
    marginLeft: 12,
    marginRight: 12,
    backgroundColor: 'rgba(23,27,34,0.94)',
    borderWidth: hairline,
    borderColor: colors.line,
    flexDirection: 'row',
  },
  roleBar: { width: 4 },
  hudBody: { flex: 1, paddingHorizontal: 12, paddingVertical: 8, gap: 1 },
  hudTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  phase: { color: colors.muted, fontSize: 11, letterSpacing: 1.4 },
  meta: { color: colors.muted, fontSize: 12, letterSpacing: 0.4 },
  task: { color: colors.text, fontSize: 14, lineHeight: 18, marginTop: 2 },
  danger: { backgroundColor: colors.hunter, paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  critical: { backgroundColor: '#8E1028' },
  safeBand: { backgroundColor: colors.surface },
  progressTrack: { height: 6, backgroundColor: colors.line, marginTop: 4 },
  progressFill: { height: 6, backgroundColor: colors.hunter },
  dangerTitle: { color: colors.ink, fontSize: 28, letterSpacing: 1 },
  dangerBody: { ...bodyMedium, color: colors.ink, fontSize: 16, lineHeight: 21 },
  alerts: { marginHorizontal: 12, gap: 8 },
  reveal: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '32%',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(9,11,14,0.88)',
    borderWidth: hairline,
    borderColor: colors.line,
    paddingVertical: 18,
    paddingHorizontal: 16,
  },
  revealTask: { ...body, color: colors.text, textAlign: 'center', fontSize: 15 },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bg,
    borderTopWidth: 2,
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
  },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  hold: { minHeight: 52, backgroundColor: colors.jail, alignItems: 'center', justifyContent: 'center' },
  cooldown: { color: colors.muted, fontSize: 12, letterSpacing: 1 },
  stack: { gap: 10 },
  copy: { ...body, color: colors.text, fontSize: 16, lineHeight: 22 },
})
