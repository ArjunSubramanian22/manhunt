import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { GameError, createRematch } from '@/api/game'
import { Button, Screen } from '@/components/ui'
import { describeEvent, eventOffsetLabel } from '@/lib/eventCopy'
import { formatClock } from '@/lib/time'
import { useGameStore } from '@/store/game'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, display, hairline, mono } from '@/theme'

export function ResultsScreen() {
  const router = useRouter()
  const { wide } = useViewport()
  const state = useGameStore((store) => store.state)
  const [error, setError] = useState<string | null>(null)
  if (!state) return null
  const cancelled = state.game.phase === 'cancelled'
  const huntersWon = !cancelled && state.game.winner === 'hunters'
  const runnersWon = !cancelled && state.game.winner === 'runners'
  const title = cancelled ? 'CANCELLED' : huntersWon ? 'HUNTERS WIN' : runnersWon ? 'RUNNERS WIN' : 'GAME ENDED'
  const accent = huntersWon ? colors.hunter : runnersWon ? colors.runner : colors.muted
  const wash = huntersWon ? '#16080C' : runnersWon ? '#071416' : colors.bg
  const events = [...state.events]
    .sort((a, b) => a.id - b.id)
    .map((event) => ({
      id: event.id,
      label: describeEvent(event.type, event.payload),
      clock: eventOffsetLabel(event.createdAt, state.game.startedAt),
      mine: event.actorMemberId === state.me.memberId,
      type: event.type,
    }))
    .filter((event): event is { id: number; label: string; clock: string; mine: boolean; type: string } => Boolean(event.label))
  const collected = events.filter((event) => event.type === 'powerup_collected' && event.mine).length
  const used = events.filter((event) => event.type === 'powerup_activated' && event.mine).length

  const stats: [string, string][] = [
    ['Duration', formatClock(state.stats.durationSeconds * 1000)],
    ['Players', String(state.members.length)],
    ['Confirmed tags', String(state.stats.confirmedTags)],
    ['Jailbreaks', String(state.stats.successfulJailbreaks)],
    ['Runners free', String(state.stats.survivingRunners)],
    ['Jailed', String(state.stats.jailedRunners)],
    ['Hunters', String(state.stats.hunters)],
  ]
  const yours: [string, string][] = [
    ['Role', state.me.role],
    ['Your tags', String(state.stats.personalTags)],
    ['Your jailbreaks', String(state.stats.personalJailbreaks)],
  ]

  return (
    <Screen style={{ backgroundColor: wash }}>
      <View style={[styles.stripe, { backgroundColor: accent }]} />
      <ScrollView contentContainerStyle={[styles.content, wide && styles.contentWide]}>
        <View style={wide ? styles.columns : undefined}>
          <View style={styles.announce}>
            <Text style={[mono, styles.kicker]}>{state.game.mode.toUpperCase()}</Text>
            <Text style={[display, styles.title, { color: accent }]}>{title}</Text>
            <Text style={styles.you}>You were {state.me.role}.</Text>
          </View>
          <View style={styles.stats}>
            {stats.map(([label, value]) => (
              <Row key={label} label={label} value={value} />
            ))}
            <View style={styles.gap} />
            {yours.map(([label, value]) => (
              <Row key={label} label={label} value={value} />
            ))}
            {state.game.powerupsEnabled || collected + used > 0 ? (
              <>
                <Row label="Power-ups collected" value={String(collected)} />
                <Row label="Power-ups used" value={String(used)} />
              </>
            ) : null}
          </View>
        </View>
        <View style={styles.roster}>
          <Text style={[display, styles.section]}>Players</Text>
          {state.members.map((member) => (
            <View key={member.memberId} style={styles.player}>
              <Text style={[bodyMedium, { flex: 1 }]} numberOfLines={1}>
                {member.nickname}
              </Text>
              <Text style={[mono, styles.playerMeta]}>{member.role}</Text>
              <Text style={[mono, styles.playerMeta]}>{member.status}</Text>
            </View>
          ))}
        </View>
        {events.length > 0 ? (
          <View style={styles.roster}>
            <Text style={[display, styles.section]}>Match timeline</Text>
            {events.map((event) => (
              <View key={event.id} style={styles.player}>
                <Text style={[mono, styles.playerMeta]}>{event.clock}</Text>
                <Text style={[body, { flex: 1, fontSize: 15 }]}>{event.label}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {state.me.isHost ? (
          <Button
            label="Play again"
            size="lg"
            onPress={() =>
              void createRematch(state.game.code)
                .then((next) => router.replace(`/game/${next.game.code}`))
                .catch((caught) => setError(caught instanceof GameError ? caught.message : 'Could not rematch'))
            }
          />
        ) : state.game.rematchCode ? (
          <Button label="Play again" size="lg" onPress={() => router.replace(`/game/${state.game.rematchCode}`)} />
        ) : null}
        <Button label="Return home" tone="ghost" onPress={() => router.replace('/')} />
      </ScrollView>
    </Screen>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[mono, styles.rowValue]}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  stripe: { height: 6 },
  content: { padding: 22, gap: 22, paddingBottom: 40 },
  contentWide: { maxWidth: 980, alignSelf: 'center', width: '100%' },
  columns: { flexDirection: 'row', gap: 48, alignItems: 'flex-start' },
  announce: { flex: 1, gap: 8 },
  kicker: { color: colors.muted, letterSpacing: 2, fontSize: 12 },
  title: { fontSize: 64, lineHeight: 66 },
  you: { ...body, color: colors.text, fontSize: 18 },
  stats: { flex: 1, borderTopWidth: hairline, borderColor: colors.line, minWidth: 260 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderBottomWidth: hairline, borderColor: colors.line },
  rowLabel: { ...body, color: colors.muted, fontSize: 15 },
  rowValue: { color: colors.text, fontSize: 16, textTransform: 'capitalize' },
  gap: { height: 16 },
  roster: { gap: 4 },
  section: { fontSize: 24, marginBottom: 6 },
  player: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, borderBottomWidth: hairline, borderColor: colors.line },
  playerMeta: { color: colors.muted, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' },
  event: { ...body, color: colors.text, fontSize: 15, lineHeight: 22, paddingVertical: 4 },
  error: { ...bodyMedium, color: colors.hunter },
})
