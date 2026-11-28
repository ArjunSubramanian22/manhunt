import { useEffect, useRef, useState } from 'react'
import { AppState, Platform, StyleSheet, Text, View } from 'react-native'
import { GameError, pauseGame, respondTag, setPresence } from '@/api/game'
import { Banner, Button, Screen, Sheet, Skeleton, Spinner } from '@/components/ui'
import { useGameLocation } from '@/location/useGameLocation'
import { activateKeepAwakeAsync } from 'expo-keep-awake'
import { useGameStore } from '@/store/game'
import { colors, display, mono, body } from '@/theme'
import { LobbyScreen } from './LobbyScreen'
import { PlayScreen } from './PlayScreen'
import { PocketScreen } from './PocketScreen'
import { ResultsScreen } from './ResultsScreen'

export function GameScreen({ code }: { code: string }) {
  const start = useGameStore((store) => store.start)
  const state = useGameStore((store) => store.state)
  const error = useGameStore((store) => store.error)
  const apply = useGameStore((store) => store.apply)
  const refresh = useGameStore((store) => store.refresh)
  const [pocket, setPocket] = useState(false)
  const [infected, setInfected] = useState(false)
  const [tagError, setTagError] = useState<string | null>(null)
  const [tagBusy, setTagBusy] = useState(false)
  const roleRef = useRef<string | null>(null)
  const phase = state?.game.phase
  const tracking = phase !== 'finished' && phase !== 'cancelled'
  const location = useGameLocation(code, tracking)

  useEffect(() => {
    void activateKeepAwakeAsync().catch(() => undefined)
  }, [])
  useEffect(() => start(code), [code, start])
  useEffect(() => {
    const role = state?.me.role
    if (!role) return
    if (roleRef.current === 'runner' && role === 'hunter') setInfected(true)
    roleRef.current = role
  }, [state?.me.role])
  useEffect(() => {
    if (!infected) return
    const id = setTimeout(() => setInfected(false), 2600)
    return () => clearTimeout(id)
  }, [infected])
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh()
    })
    return () => sub.remove()
  }, [refresh])
  useEffect(() => {
    if (location.background === 'unknown') return
    void setPresence(code, location.background === 'granted').then(apply).catch(() => undefined)
  }, [location.background, code, apply])

  const incoming = state?.pendingTags.find((tag) => tag.runnerMemberId === state.me.memberId && tag.status === 'pending')
  const review = state?.pendingTags.find((tag) => tag.runnerMemberId === state.me.memberId && tag.status === 'disputed')
  const notified = useRef<string | null>(null)
  useEffect(() => {
    const tag = incoming
    if (!tag || Platform.OS === 'web' || notified.current === tag.id) return
    notified.current = tag.id
    void import('expo-notifications')
      .then((Notifications) =>
        Notifications.scheduleNotificationAsync({
          content: { title: 'Tagged', body: `${tag.hunterNickname} says they tagged you. Confirm only if they touched you.` },
          trigger: null,
        }),
      )
      .catch(() => undefined)
  }, [incoming])

  async function answer(decision: 'accept' | 'dispute') {
    if (!state || !incoming || tagBusy) return
    setTagBusy(true)
    setTagError(null)
    try {
      const next = await respondTag(state.game.code, incoming.id, decision)
      apply(next)
    } catch (caught) {
      setTagError(caught instanceof GameError ? caught.message : 'Try again')
    } finally {
      setTagBusy(false)
    }
  }

  const flash = infected ? (
    <View style={styles.infect} accessibilityRole="alert">
      <Text style={[mono, styles.infectKicker]}>INFECTION</Text>
      <Text style={[display, styles.infectTitle]}>{"YOU'VE BEEN INFECTED"}</Text>
      <Text style={styles.infectBody}>You are a hunter. Runner locations are on your map. The match keeps going.</Text>
    </View>
  ) : null

  if (!state) {
    return (
      <Screen style={{ padding: 22, gap: 14, justifyContent: 'center' }}>
        <Skeleton width={120} />
        <Skeleton height={64} width={240} />
        <Skeleton height={52} />
        <Skeleton height={52} />
        <Spinner />
        {error ? <Banner text={error} /> : null}
      </Screen>
    )
  }

  const running = state.game.phase === 'head_start' || state.game.phase === 'active' || state.game.phase === 'paused'
  let bodyView = (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <PlayScreen fix={location.fix} onPocket={() => setPocket(true)} />
    </View>
  )
  if (pocket && running) {
    bodyView = (
      <PocketScreen
        fix={location.fix}
        onMap={() => setPocket(false)}
        onPause={() => {
          void pauseGame(code, 'safety').then(apply).catch(() => undefined)
        }}
      />
    )
  } else if (state.game.phase === 'lobby') {
    bodyView = <LobbyScreen foreground={location.foreground} background={location.background} />
  } else if (state.game.phase === 'finished' || state.game.phase === 'cancelled') {
    bodyView = <ResultsScreen />
  }
  return (
    <View style={{ flex: 1 }}>
      {bodyView}
      {flash}
      <Sheet visible={Boolean(incoming)} title="Tagged" onClose={() => undefined} dismissable={false}>
        {incoming ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.sheetCopy}>{incoming.hunterNickname} says they tagged you. Confirm only if they actually touched you. GPS is not proof.</Text>
            {tagError ? <Text style={styles.sheetCopy}>{tagError}</Text> : null}
            <Button label={tagBusy ? 'Sending' : 'Confirm tag'} tone="hunter" onPress={() => void answer('accept')} disabled={tagBusy} />
            <Button label="Dispute" tone="ghost" onPress={() => void answer('dispute')} disabled={tagBusy} />
          </View>
        ) : null}
      </Sheet>
      <Sheet visible={Boolean(review) && !incoming} title="Tag review" onClose={() => undefined} dismissable={false}>
        {review ? (
          <Text style={styles.sheetCopy}>
            {review.hunterNickname} asked for a tag, but GPS could not corroborate it. The host decides. You are not infected unless they confirm a real touch.
          </Text>
        ) : null}
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  infect: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#16080C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 12,
    zIndex: 30,
  },
  infectKicker: { color: colors.hunter, letterSpacing: 3, fontSize: 13 },
  infectTitle: { color: colors.hunter, fontSize: 64, lineHeight: 64, textAlign: 'center' },
  infectBody: { ...body, color: colors.text, fontSize: 18, lineHeight: 26, textAlign: 'center' },
  sheetCopy: { ...body, color: colors.text, fontSize: 16, lineHeight: 22 },
})
