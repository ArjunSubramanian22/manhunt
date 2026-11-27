import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { setPresence, pauseGame } from '@/api/game'
import { Banner, Screen, Spinner } from '@/components/ui'
import { useGameLocation } from '@/location/useGameLocation'
import { activateKeepAwakeAsync } from 'expo-keep-awake'
import { useGameStore } from '@/store/game'
import { colors } from '@/theme'
import { LobbyScreen } from './LobbyScreen'
import { PlayScreen } from './PlayScreen'
import { PocketScreen } from './PocketScreen'
import { ResultsScreen } from './ResultsScreen'

export function GameScreen({ code }: { code: string }) {
  const start = useGameStore((store) => store.start)
  const state = useGameStore((store) => store.state)
  const error = useGameStore((store) => store.error)
  const apply = useGameStore((store) => store.apply)
  const [pocket, setPocket] = useState(false)
  const phase = state?.game.phase
  const tracking = phase !== 'finished' && phase !== 'cancelled'
  const location = useGameLocation(code, tracking)

  useEffect(() => {
    void activateKeepAwakeAsync()
  }, [])
  useEffect(() => start(code), [code, start])
  useEffect(() => {
    if (location.background === 'unknown') return
    void setPresence(code, location.background === 'granted').then(apply).catch(() => undefined)
  }, [location.background, code, apply])

  if (!state) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <Spinner />
        {error ? <Banner text={error} /> : null}
      </Screen>
    )
  }

  const running = state.game.phase === 'head_start' || state.game.phase === 'active' || state.game.phase === 'paused'
  if (pocket && running) {
    return (
      <PocketScreen
        onMap={() => setPocket(false)}
        onPause={() => {
          void pauseGame(code, 'safety').then(apply).catch(() => undefined)
        }}
      />
    )
  }
  if (state.game.phase === 'lobby') return <LobbyScreen foreground={location.foreground} background={location.background} />
  if (state.game.phase === 'finished' || state.game.phase === 'cancelled') return <ResultsScreen />
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <PlayScreen fix={location.fix} onPocket={() => setPocket(true)} />
    </View>
  )
}
