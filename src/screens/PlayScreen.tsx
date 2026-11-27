import { useEffect, useRef, useState } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GameError, activatePowerup, cancelJailbreak, collectPowerup, endGame, leaveGame, pauseGame, requestTag, resolveTag, respondTag, resumeGame, startJailbreak } from '@/api/game'
import { Countdown } from '@/components/Countdown'
import { Banner, Button, Sheet } from '@/components/ui'
import { GameMap } from '@/maps/GameMap'
import { PowerUpActivationSheet, PowerUpEffectIndicator, PowerUpInventory, powerupFeedback } from '@/components/powerups'
import { playAlert } from '@/lib/audio'
import { haversineMeters } from '@/lib/geo'
import { POWERUP_META, pingScheduleLabel } from '@/lib/modifiers'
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
  const [menu, setMenu] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dockHeight, setDockHeight] = useState(148)
  const [armOpen, setArmOpen] = useState(false)
  const [powerPending, setPowerPending] = useState(false)
  const [powerError, setPowerError] = useState<string | null>(null)
  const powerKey = useRef<string | null>(null)
  const collectKey = useRef<string | null>(null)
  const [showRole, setShowRole] = useState(() => useGameStore.getState().state?.game.phase === 'head_start')
  const [reveal] = useState(() => new Animated.Value(0))
  const previous = useRef<string | null>(null)
  const tagKey = useRef<string | null>(null)
  const holdRequest = useRef<Promise<unknown>>(Promise.resolve())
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
  const incoming = state.pendingTags.find((tag) => tag.runnerMemberId === state.me.memberId && tag.status === 'pending')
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
  const holdLeft =
    state.me.jailbreak.reason === 'holding' && state.me.jailbreak.endsAt
      ? Math.max(0, Math.ceil((Date.parse(state.me.jailbreak.endsAt) - (now + offsetMs)) / 1000))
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
  const powerupsOn = state.game.powerupsEnabled === true
  const held = state.inventory?.kind ?? null
  const nearestPickup = powerupsOn
    ? (state.pickups ?? []).find((pickup) => {
        if (!mePoint) return false
        const runnerItem = pickup.kind !== 'expose'
        if (runnerItem && (state.me.role !== 'runner' || state.me.status !== 'active')) return false
        if (!runnerItem && (state.me.role !== 'hunter' || state.me.status !== 'active')) return false
        const distance = haversineMeters(mePoint.latitude, mePoint.longitude, pickup.latitude, pickup.longitude)
        const pad = Math.min(Math.max(mePoint.accuracy ?? 0, 0), 25)
        return distance <= pickup.radiusM + pad
      })
    : undefined

  async function confirmPower(action: () => Promise<typeof state>) {
    setPowerError(null)
    setPowerPending(true)
    try {
      const next = await action()
      if (next) apply(next)
      powerKey.current = null
      collectKey.current = null
      setArmOpen(false)
      void powerupFeedback(true)
    } catch (caught) {
      setPowerError(caught instanceof GameError ? caught.message : 'That power-up did not activate')
      void powerupFeedback(false)
    } finally {
      setPowerPending(false)
    }
  }

  return (
    <View style={styles.fill}>
      <GameMap
        center={{ latitude: state.game.centerLat, longitude: state.game.centerLng }}
        radiusM={state.game.radiusM}
        jail={state.game.mode === 'classic' ? { latitude: state.game.jailLat, longitude: state.game.jailLng } : null}
        me={mePoint}
        teammates={state.teammates.map((mate) => ({
          id: mate.memberId,
          latitude: mate.lat,
          longitude: mate.lng,
          label: mate.ageSeconds >= 15 ? `${mate.nickname} · ${mate.ageSeconds}s` : mate.nickname,
          color: roleColor(mate.role),
        }))}
        reveals={[
          ...state.reveals.map((revealItem) => ({
            id: revealItem.memberId,
            latitude: revealItem.centerLat,
            longitude: revealItem.centerLng,
            radiusM: revealItem.radiusM,
            label: `${revealItem.source === 'expose' ? 'EXPOSE · ' : ''}${revealItem.nickname} · ${revealItem.ageSeconds}s${revealItem.stale ? ' · stale' : ''}`,
            stale: revealItem.stale,
          })),
          ...(state.me.role === 'runner' ? (state.recon ?? []) : []).map((circle, index) => ({
            id: `recon-${index}-${circle.nickname}`,
            latitude: circle.lat,
            longitude: circle.lng,
            radiusM: Math.max(60, circle.radiusM),
            label: `RECON · ${circle.nickname}`,
            stale: true,
          })),
        ]}
        pickups={(state.game.powerupsEnabled ? state.pickups ?? [] : []).map((pickup) => ({
          id: pickup.id,
          latitude: pickup.latitude,
          longitude: pickup.longitude,
          radiusM: pickup.radiusM,
          label: `${POWERUP_META[pickup.kind].label} · ${Math.max(1, Math.ceil(pickup.remainingMs / 1000))}s`,
          color: POWERUP_META[pickup.kind].color,
        }))}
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
              {state.stats.hunters} HUNTERS · {state.stats.survivingRunners} FREE
              {state.game.mode === 'classic' && state.stats.jailedRunners > 0 ? ` · ${state.stats.jailedRunners} JAILED` : ''}
            </Text>
            <Text style={[bodyMedium, styles.task]}>{task}</Text>
            {state.game.pingStart && state.game.pingStart !== 'default' ? (
              <Text style={[mono, styles.meta]}>{pingScheduleLabel(state.game).toUpperCase()}</Text>
            ) : null}
            <Text style={[mono, styles.meta, staleFix && { color: colors.jail }]}>
              GPS {age == null ? '—' : `${age}s`}
              {accuracy != null && accuracy > 0 ? ` ±${Math.round(accuracy)}m` : ''}
              {staleFix ? ' STALE' : ''} · {state.game.revealsOpen === false ? 'PINGS CLOSED' : `PING ${Math.max(0, Math.ceil(state.game.pingRemainingMs / 1000))}s`}
            </Text>
          </View>
        </View>
        {powerupsOn && (state.recon?.length ?? 0) > 0 ? (
          <PowerUpEffectIndicator text="RECON is a 15-second snapshot. These circles do not follow the hunters." />
        ) : null}
        {state.me.role === 'runner' && state.me.proximity === 'danger' ? (
          <View style={styles.danger} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            <Text style={[display, styles.dangerTitle]}>DANGER</Text>
            <Text style={styles.dangerBody}>A hunter is within 25 meters. No direction is given.</Text>
          </View>
        ) : null}
        <View style={[styles.alerts, { maxWidth: wide ? 420 : undefined }]}>
          {state.me.role === 'runner' && state.me.proximity === 'warning' ? <Banner tone="warn" title="WARNING" text="A hunter is within 50 meters." /> : null}
          {state.me.role === 'runner' && state.me.proximity === 'near' ? <Banner tone="info" text="A hunter is within 80 meters." /> : null}
          {state.me.role === 'runner' && state.me.proximity === 'unknown' ? <Banner tone="info" text="No reliable hunter fix. Stay alert." /> : null}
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
        {powerupsOn ? (
          <PowerUpInventory
            kind={held}
            usesSpent={state.inventory?.usesSpent ?? 0}
            usesMax={state.inventory?.usesMax ?? state.game.powerupUsesMax ?? 3}
            pending={powerPending}
            onActivate={() => setArmOpen(true)}
          />
        ) : null}
        {nearestPickup ? (
          <Button
            label={powerPending ? 'Collecting' : `Collect ${POWERUP_META[nearestPickup.kind].label}`}
            onPress={() => {
              if (!collectKey.current) collectKey.current = crypto.randomUUID()
              void confirmPower(() => collectPowerup(state.game.code, nearestPickup.id, collectKey.current ?? crypto.randomUUID()))
            }}
            disabled={powerPending}
          />
        ) : null}
        {state.me.role === 'hunter' && state.game.phase === 'active' ? (
          <Button label="Tag" tone="hunter" size="lg" onPress={() => setTagOpen(true)} />
        ) : null}
        {state.me.tagCooldownSeconds > 0 && state.me.role === 'hunter' ? (
          <Text style={[mono, styles.cooldown]}>TAG IN {state.me.tagCooldownSeconds}s</Text>
        ) : null}
        {state.me.jailbreak.reason === 'ready' || state.me.jailbreak.reason === 'holding' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hold jailbreak"
            onPressIn={() => {
              holdRequest.current = act(() => startJailbreak(state.game.code))
            }}
            onPressOut={() => {
              void holdRequest.current.then(() => act(() => cancelJailbreak(state.game.code)))
            }}
            style={styles.hold}
          >
            <Text style={[display, { color: colors.ink, fontSize: 18, letterSpacing: 0.8 }]}>
              {state.me.jailbreak.reason === 'holding' ? `HOLDING ${holdLeft ?? ''}`.trim() : 'HOLD JAILBREAK'}
            </Text>
          </Pressable>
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
      <PowerUpActivationSheet
        visible={armOpen && Boolean(held)}
        kind={held}
        pending={powerPending}
        error={powerError}
        onClose={() => setArmOpen(false)}
        onConfirm={() => {
          if (!powerKey.current) powerKey.current = crypto.randomUUID()
          void confirmPower(() => activatePowerup(state.game.code, powerKey.current ?? crypto.randomUUID()))
        }}
      />
      <Sheet visible={Boolean(incoming)} title="Tagged" onClose={() => undefined} dismissable={false}>
        {incoming ? (
          <View style={styles.stack}>
            <Text style={styles.copy}>{incoming.hunterNickname} says they tagged you. Confirm only if they actually touched you. GPS is not proof.</Text>
            <Button label="Confirm tag" tone="hunter" onPress={() => void act(() => respondTag(state.game.code, incoming.id, 'accept'))} />
            <Button label="Dispute" tone="ghost" onPress={() => void act(() => respondTag(state.game.code, incoming.id, 'dispute'))} />
          </View>
        ) : null}
      </Sheet>
      <Sheet visible={tagOpen} title="Tag a runner" onClose={() => setTagOpen(false)}>
        <View style={styles.stack}>
          {state.tagTargets.length === 0 ? (
            <Text style={styles.copy}>No runner is close enough for GPS to corroborate a tag. Move closer, then try again.</Text>
          ) : (
            state.tagTargets.map((target) => (
              <Button
                key={target.memberId}
                label={`${target.nickname} · ${target.band}`}
                tone="hunter"
                onPress={() => {
                  if (!tagKey.current) tagKey.current = crypto.randomUUID()
                  void act(async () => {
                    const next = await requestTag(state.game.code, target.memberId, tagKey.current ?? crypto.randomUUID())
                    tagKey.current = null
                    setTagOpen(false)
                    return next
                  })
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

function objective(state: GameState) {
  const { role, status } = state.me
  const phase = state.game.phase
  const mode = state.game.mode
  if (phase === 'paused') return 'Hold still. The match is paused.'
  if (phase === 'head_start' && role === 'hunter') return 'Hold position. Runners have a head start.'
  if (phase === 'head_start' && role === 'runner') return 'Move now. Hunters are not released yet.'
  if (phase === 'head_start') return 'Head start is running.'
  if (status === 'jailed') return 'You are jailed. A free runner can hold Jailbreak.'
  if (status === 'eliminated') return 'You are out of this match.'
  if (role === 'hunter' && mode === 'infection') return 'Tag a runner by hand to infect them.'
  if (role === 'hunter') return 'Find runners and tag them by hand.'
  if (role === 'runner' && mode === 'infection') return 'Stay human until time runs out.'
  if (role === 'runner') return 'Stay free until time runs out.'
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
