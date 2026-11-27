import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { GameError, cancelJailbreak, endGame, leaveGame, pauseGame, requestTag, resolveTag, respondTag, resumeGame, startJailbreak } from '@/api/game'
import { Countdown } from '@/components/Countdown'
import { Banner, Button, Sheet } from '@/components/ui'
import { GameMap } from '@/maps/GameMap'
import { playAlert } from '@/lib/audio'
import type { Fix } from '@/location/types'
import { useGameStore } from '@/store/game'
import { usePreferences } from '@/store/preferences'
import { colors, display, roleColor } from '@/theme'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export function PlayScreen({ fix, onPocket }: { fix: Fix | null; onPocket: () => void }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const state = useGameStore((store) => store.state)
  const offsetMs = useGameStore((store) => store.offsetMs)
  const connected = useGameStore((store) => store.connected)
  const lastSyncAt = useGameStore((store) => store.lastSyncAt)
  const refresh = useGameStore((store) => store.refresh)
  const apply = useGameStore((store) => store.apply)
  const sound = usePreferences((store) => store.sound)
  const [focus, setFocus] = useState(1)
  const [tagOpen, setTagOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const previous = useRef<string | null>(null)
  const tagKey = useRef<string | null>(null)
  const holdRequest = useRef<Promise<unknown>>(Promise.resolve())
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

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
  const syncAge = lastSyncAt ? Math.round((now - lastSyncAt) / 1000) : null
  const mePoint = fix
    ? { latitude: fix.latitude, longitude: fix.longitude, color: accent, accuracy: fix.accuracy }
    : state.me.myLat != null && state.me.myLng != null
      ? { latitude: state.me.myLat, longitude: state.me.myLng, color: accent, accuracy: state.me.accuracyM ?? undefined }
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
          label: mate.nickname,
          color: roleColor(mate.role),
        }))}
        reveals={state.reveals.map((reveal) => ({
          id: reveal.memberId,
          latitude: reveal.centerLat,
          longitude: reveal.centerLng,
          radiusM: reveal.radiusM,
          label: reveal.nickname,
          stale: reveal.stale,
        }))}
        focusToken={focus}
      />
      <View pointerEvents="box-none" style={[styles.hud, { paddingTop: insets.top + 8 }]}>
        <View style={styles.top}>
          <Text style={[display, { color: accent, letterSpacing: 2 }]}>{state.me.role.toUpperCase()}</Text>
          <Text style={styles.kicker}>{state.game.phase === 'head_start' ? 'HEAD START' : state.game.phase === 'paused' ? 'PAUSED' : 'TIME LEFT'}</Text>
          <Countdown
            endsAt={state.game.phaseEndsAt}
            frozen={state.game.timerFrozen}
            frozenMs={state.game.remainingMs}
            offsetMs={offsetMs}
            color={colors.text}
            onElapsed={() => void refresh()}
          />
          <Text style={styles.kicker}>
            {state.stats.survivingRunners} runners free · next ping {Math.max(0, Math.ceil(state.game.pingRemainingMs / 1000))}s
          </Text>
          <Text style={styles.kicker}>
            GPS {age == null ? '—' : `${age}s`} · {connected && (syncAge ?? 99) < 12 ? 'LIVE' : 'RECONNECTING'}
          </Text>
        </View>
        {state.game.phase === 'paused' ? (
          <Banner tone="warn" text={`Paused by ${state.game.pausedByNickname ?? 'a player'}. ${state.game.pauseReason ?? 'Safety'}.`} />
        ) : null}
        {state.me.outsideBoundary ? (
          <Banner tone="warn" text={`Outside the boundary. Return within ${state.me.graceRemainingSeconds}s. This does not eliminate you.`} />
        ) : null}
        {state.me.role === 'runner' && state.me.proximity === 'danger' ? <Banner text="DANGER · hunter within 25m" /> : null}
        {state.me.role === 'runner' && state.me.proximity === 'warning' ? <Banner tone="warn" text="WARNING · hunter within 50m" /> : null}
        {state.me.role === 'runner' && state.me.proximity === 'near' ? <Banner tone="info" text="A hunter is within 80m." /> : null}
        {state.me.role === 'runner' && state.me.proximity === 'unknown' ? <Banner tone="info" text="No reliable hunter fix. Stay alert." /> : null}
        {error ? <Banner text={error} /> : null}
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
        {state.me.role === 'hunter' && state.game.phase === 'active' ? (
          <Button label="Tag" tone="hunter" onPress={() => setTagOpen(true)} />
        ) : null}
        {state.me.jailbreak.reason === 'ready' || state.me.jailbreak.reason === 'holding' ? (
          <Pressable
            onPressIn={() => {
              holdRequest.current = act(() => startJailbreak(state.game.code))
            }}
            onPressOut={() => {
              void holdRequest.current.then(() => act(() => cancelJailbreak(state.game.code)))
            }}
            style={styles.hold}
          >
            <Text style={[display, { color: '#090D12', fontSize: 20 }]}>
              {state.me.jailbreak.reason === 'holding' ? 'HOLDING JAILBREAK' : 'HOLD JAILBREAK'}
            </Text>
          </Pressable>
        ) : null}
        <View style={styles.row}>
          <Button label="Pocket" tone="ghost" onPress={onPocket} />
          <Button label="Recenter" tone="ghost" onPress={() => setFocus((value) => value + 1)} />
          {state.game.phase === 'paused' && (state.me.isHost || state.me.role === 'referee') ? (
            <Button label="Resume" onPress={() => void act(() => resumeGame(state.game.code))} />
          ) : (
            <Button label="Pause" tone="jail" onPress={() => void act(() => pauseGame(state.game.code, 'safety'))} />
          )}
        </View>
        <Pressable onPress={() => setMenu(true)}>
          <Text style={styles.more}>Leave or end</Text>
        </Pressable>
      </View>
      <Sheet visible={Boolean(incoming)} title="Tagged" onClose={() => undefined}>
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
      <Sheet visible={menu || reviews.length > 0 && menu} title="Game" onClose={() => setMenu(false)}>
        <View style={styles.stack}>
          {reviews.map((tag) => (
            <View key={tag.id} style={styles.stack}>
              <Text style={styles.copy}>
                {tag.hunterNickname} → {tag.runnerNickname} ({tag.status})
              </Text>
              {state.me.isHost || state.me.role === 'referee' ? (
                <View style={styles.row}>
                  <Button label="Confirm" onPress={() => void act(() => resolveTag(state.game.code, tag.id, 'confirm'))} />
                  <Button label="Reject" tone="ghost" onPress={() => void act(() => resolveTag(state.game.code, tag.id, 'reject'))} />
                </View>
              ) : null}
            </View>
          ))}
          <Button
            label="Leave game"
            tone="ghost"
            onPress={() =>
              void leaveGame(state.game.code)
                .then(() => router.replace('/'))
                .catch((caught) => setError(caught instanceof Error ? caught.message : 'Could not leave'))
            }
          />
          {state.me.isHost || state.me.role === 'referee' ? (
            <Button
              label="End game"
              tone="hunter"
              onPress={() => void act(() => endGame(state.game.code)).then(() => setMenu(false))}
            />
          ) : null}
        </View>
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  hud: { position: 'absolute', top: 0, left: 12, right: 12, gap: 8 },
  top: { backgroundColor: 'rgba(9,13,18,0.78)', borderRadius: 20, padding: 14 },
  kicker: { color: colors.muted, letterSpacing: 1.2, fontSize: 13 },
  bottom: { position: 'absolute', left: 12, right: 12, bottom: 0, gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  hold: { minHeight: 64, borderRadius: 16, backgroundColor: colors.jail, alignItems: 'center', justifyContent: 'center' },
  stack: { gap: 10 },
  copy: { color: colors.text, fontSize: 16, lineHeight: 22 },
  more: { color: colors.muted, textAlign: 'center', padding: 8 },
})
