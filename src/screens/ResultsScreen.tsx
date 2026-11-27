import { StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { GameError, createRematch } from '@/api/game'
import { Button, Screen } from '@/components/ui'
import { useGameStore } from '@/store/game'
import { colors, display } from '@/theme'
import { useState } from 'react'

export function ResultsScreen() {
  const router = useRouter()
  const state = useGameStore((store) => store.state)
  const [error, setError] = useState<string | null>(null)
  if (!state) return null
  const winner = state.game.winner === 'hunters' ? 'HUNTERS WIN' : state.game.winner === 'runners' ? 'RUNNERS WIN' : 'GAME ENDED'
  const minutes = Math.max(1, Math.round(state.stats.durationSeconds / 60))

  return (
    <Screen style={styles.screen}>
      <Text style={[display, styles.kicker]}>{state.game.mode.toUpperCase()}</Text>
      <Text style={[display, styles.title, { color: state.game.winner === 'hunters' ? colors.hunter : colors.runner }]}>{winner}</Text>
      <Text style={styles.line}>{state.stats.survivingRunners} runners still free</Text>
      <Text style={styles.line}>{minutes} min on the clock</Text>
      <Text style={styles.line}>{state.stats.confirmedTags} confirmed tags</Text>
      <Text style={styles.line}>{state.stats.successfulJailbreaks} jailbreaks</Text>
      <View style={styles.card}>
        <Text style={styles.line}>You were {state.me.role}</Text>
        <Text style={styles.line}>{state.stats.personalTags} tags by you</Text>
        <Text style={styles.line}>{state.stats.personalJailbreaks} jailbreaks by you</Text>
      </View>
      {error ? <Text style={{ color: colors.hunter }}>{error}</Text> : null}
      {state.me.isHost ? (
        <Button
          label="Play again"
          onPress={() =>
            void createRematch(state.game.code)
              .then((next) => router.replace(`/game/${next.game.code}`))
              .catch((caught) => setError(caught instanceof GameError ? caught.message : 'Could not rematch'))
          }
        />
      ) : state.game.rematchCode ? (
        <Button label="Join rematch" onPress={() => router.replace(`/game/${state.game.rematchCode}`)} />
      ) : null}
      <Button label="Home" tone="ghost" onPress={() => router.replace('/')} />
    </Screen>
  )
}

const styles = StyleSheet.create({
  screen: { padding: 22, justifyContent: 'center', gap: 10 },
  kicker: { color: colors.muted, letterSpacing: 3 },
  title: { fontSize: 56, lineHeight: 60 },
  line: { color: colors.text, fontSize: 18 },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 6, marginVertical: 8 },
})
