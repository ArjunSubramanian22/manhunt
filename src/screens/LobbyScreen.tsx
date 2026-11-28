import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import { Copy, QrCode, Share2, Shuffle } from 'lucide-react-native'
import {
  GameError,
  approveJoin,
  endGame,
  leaveGame,
  randomizeHunters,
  rejectJoin,
  removeMember,
  setMemberRole,
  startGame,
  transferHost,
} from '@/api/game'
import { QRCodeView } from '@/components/QRCode'
import { Avatar, Banner, Button, Screen, Sheet } from '@/components/ui'
import type { GameState, Member } from '@/domain'
import { invitationUrl } from '@/env'
import { formatSpan } from '@/lib/time'
import { useGameStore } from '@/store/game'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, display, hairline, mono } from '@/theme'
import type { BackgroundPermission, ForegroundPermission } from '@/location/types'

export function LobbyScreen({
  foreground,
  background,
}: {
  foreground: ForegroundPermission
  background: BackgroundPermission
}) {
  const router = useRouter()
  const { wide, width } = useViewport()
  const state = useGameStore((store) => store.state)
  const apply = useGameStore((store) => store.apply)
  const [error, setError] = useState<string | null>(null)
  const [player, setPlayer] = useState<Member | null>(null)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const [qr, setQr] = useState(false)

  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(null), 1600)
    return () => clearTimeout(id)
  }, [copied])

  if (!state) return null
  const code = state.game.code
  const url = invitationUrl(code)
  const hunters = state.members.filter((member) => member.role === 'hunter')
  const runners = state.members.filter((member) => member.role === 'runner')
  const referees = state.members.filter((member) => member.role === 'referee')
  const waitingOnGps = [...hunters, ...runners].filter((member) => !member.locationReady)
  const canStart = hunters.length === state.game.hunterCount && runners.length >= 1 && waitingOnGps.length === 0
  const columns = width >= 720

  async function run(action: () => Promise<GameState | void>) {
    setError(null)
    try {
      const next = await action()
      if (next) apply(next)
    } catch (caught) {
      setError(caught instanceof GameError ? caught.message : 'That did not work')
    }
  }

  async function copy(value: string, which: 'code' | 'link') {
    try {
      await Clipboard.setStringAsync(value)
      setCopied(which)
    } catch {
      setError('Could not copy')
    }
  }

  const identity = (
    <View style={styles.identity}>
      <Text style={styles.kicker}>Lobby</Text>
      <Text style={[display, styles.code]} adjustsFontSizeToFit numberOfLines={1} minimumFontScale={0.6}>
        {code}
      </Text>
      <Text style={[mono, styles.capacity]}>
        {state.members.length}/{state.game.maxPlayers} PLAYERS
      </Text>
      <View style={styles.row}>
        <Button label={copied === 'code' ? 'Code copied' : 'Copy code'} tone="secondary" size="sm" icon={<Copy color={colors.text} size={14} />} onPress={() => void copy(code, 'code')} style={{ flex: 1 }} />
        <Button label={copied === 'link' ? 'Link copied' : 'Copy invite'} tone="secondary" size="sm" onPress={() => void copy(url, 'link')} style={{ flex: 1 }} />
      </View>
      <View style={styles.row}>
        <Button label="Share" tone="ghost" size="sm" icon={<Share2 color={colors.text} size={14} />} onPress={() => void Share.share({ message: `Join my HUNT game ${code}\n${url}` })} style={{ flex: 1 }} />
        <Button label={qr ? 'Hide QR' : 'Show QR'} tone="ghost" size="sm" icon={<QrCode color={colors.text} size={14} />} onPress={() => setQr((value) => !value)} style={{ flex: 1 }} />
      </View>
      {qr ? (
        <View style={styles.qr}>
          <QRCodeView value={url} size={168} />
          <Text style={styles.note}>{url}</Text>
        </View>
      ) : null}
      <Summary state={state} />
      <Text style={styles.note}>
        After the head start, hunters see live runner locations. Runners see other runners and a distance warning only. They never see hunter coordinates.
      </Text>
      <Banner
        tone={foreground === 'granted' ? 'info' : 'warn'}
        text={
          foreground === 'granted'
            ? background === 'granted'
              ? 'Location ready, including background updates.'
              : background === 'unsupported'
                ? 'Location ready. Keep this page open and the phone unlocked.'
                : 'Foreground location is on. Allow background location for Pocket Mode.'
            : 'Location is not ready yet.'
        }
      />
      {state.me.isHost ? (
        <Button label="End lobby" tone="ghost" onPress={() => void run(async () => { await endGame(code); router.replace('/') })} />
      ) : null}
    </View>
  )

  const roster = (
    <View style={styles.roster}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {state.joinRequests.length > 0 ? (
        <View style={styles.block}>
          <Text style={[display, styles.teamTitle]}>Requests</Text>
          {state.joinRequests.map((request) => (
            <View key={request.id} style={styles.request}>
              <Avatar id={request.avatar} label={request.nickname} size={32} />
              <Text style={[bodyMedium, { flex: 1 }]} numberOfLines={1}>
                {request.nickname}
              </Text>
              <Button label="Allow" size="sm" onPress={() => void run(() => approveJoin(code, request.id))} />
              <Button label="No" tone="ghost" size="sm" onPress={() => void run(() => rejectJoin(code, request.id))} />
            </View>
          ))}
        </View>
      ) : null}
      {state.me.isHost ? (
        <Button label="Randomize teams" tone="secondary" icon={<Shuffle color={colors.text} size={16} />} onPress={() => void run(() => randomizeHunters(code))} />
      ) : null}
      <Team title="Hunters" color={colors.hunter} members={hunters} columns={columns} me={state.me.memberId} host={state.me.isHost} onPress={setPlayer} />
      <Team title="Runners" color={colors.runner} members={runners} columns={columns} me={state.me.memberId} host={state.me.isHost} onPress={setPlayer} />
      {referees.length > 0 ? (
        <Team title="Referees" color={colors.primary} members={referees} columns={columns} me={state.me.memberId} host={state.me.isHost} onPress={setPlayer} />
      ) : null}
    </View>
  )

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
        {wide ? (
          <View style={styles.split}>
            {identity}
            {roster}
          </View>
        ) : (
          <>
            {identity}
            {roster}
          </>
        )}
      </ScrollView>
      <View style={styles.footer}>
        {state.me.isHost ? (
          <>
            <Text style={styles.note}>
              {waitingOnGps.length > 0
                ? `${waitingOnGps.map((member) => member.nickname).join(', ')} still need a fresh GPS fix.`
                : canStart
                  ? 'Roles are set and GPS is live. Start when everyone is on the field.'
                  : startBlocker(hunters.length, runners.length, state.game.hunterCount)}
            </Text>
            <Button label="Start match" size="lg" onPress={() => void run(() => startGame(code))} disabled={!canStart} />
          </>
        ) : (
          <>
            <Text style={styles.note}>Waiting for the host to start the match.</Text>
            <Button
              label="Leave lobby"
              tone="ghost"
              onPress={() =>
                void leaveGame(code)
                  .then(() => router.replace('/'))
                  .catch((caught) => setError(caught instanceof Error ? caught.message : 'Could not leave'))
              }
            />
          </>
        )}
      </View>
      <Sheet visible={Boolean(player)} title={player?.nickname ?? ''} onClose={() => setPlayer(null)}>
        {player ? (
          <View style={{ gap: 10 }}>
            <Button label="Hunter" tone="hunter" onPress={() => void run(async () => { const next = await setMemberRole(code, player.memberId, 'hunter'); setPlayer(null); return next })} />
            <Button label="Runner" tone="runner" onPress={() => void run(async () => { const next = await setMemberRole(code, player.memberId, 'runner'); setPlayer(null); return next })} />
            <Button label="Referee" tone="ghost" onPress={() => void run(async () => { const next = await setMemberRole(code, player.memberId, 'referee'); setPlayer(null); return next })} />
            <Button label="Make host" tone="ghost" onPress={() => void run(async () => { const next = await transferHost(code, player.memberId); setPlayer(null); return next })} />
            {player.memberId !== state.me.memberId ? (
              <Button label="Remove" tone="ghost" onPress={() => void run(async () => { const next = await removeMember(code, player.memberId); setPlayer(null); return next })} />
            ) : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  )
}

function startBlocker(hunters: number, runners: number, hunterCount: number) {
  const parts: string[] = []
  if (hunters !== hunterCount) parts.push(`Assign ${hunterCount} hunters (${hunters} now).`)
  if (runners < 1) parts.push('Add at least one runner.')
  return parts.join(' ')
}

function Summary({ state }: { state: GameState }) {
  const rows: [string, string][] = [
    ['Mode', 'Infection'],
    ['Boundary', `${state.game.radiusM} m`],
    ['Starting hunters', String(state.game.hunterCount)],
    ['Hunters now', String(state.stats.hunters)],
    ['Runners now', String(state.stats.survivingRunners)],
    ['Head start', formatSpan(state.game.headStartSeconds)],
    ['Length', formatSpan(state.game.durationSeconds)],
  ]
  return (
    <View style={styles.summary}>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>{label}</Text>
          <Text style={[mono, styles.summaryValue]}>{value}</Text>
        </View>
      ))}
    </View>
  )
}

function Team({
  title,
  color,
  members,
  columns,
  me,
  host,
  onPress,
}: {
  title: string
  color: string
  members: Member[]
  columns: boolean
  me: string
  host: boolean
  onPress: (member: Member) => void
}) {
  return (
    <View style={styles.block}>
      <View style={styles.teamHead}>
        <View style={[styles.swatch, { backgroundColor: color }]} />
        <Text style={[display, styles.teamTitle]}>{title}</Text>
        <Text style={[mono, { color }]}>{members.length}</Text>
      </View>
      {members.length === 0 ? <Text style={styles.note}>None yet</Text> : null}
      <View style={columns ? styles.grid : undefined}>
        {members.map((member) => (
          <Pressable
            key={member.memberId}
            disabled={!host}
            accessibilityRole={host ? 'button' : 'text'}
            onPress={() => onPress(member)}
            style={[styles.player, columns && styles.playerCol]}
          >
            <Avatar id={member.avatar} label={member.nickname} size={32} />
            <View style={{ flex: 1 }}>
              <Text style={[bodyMedium, { fontSize: 15 }]} numberOfLines={1}>
                {member.nickname}
                {member.memberId === me ? ' · YOU' : ''}
              </Text>
              {member.isHost ? <Text style={[mono, { color: colors.primary, fontSize: 11, letterSpacing: 1 }]}>HOST</Text> : null}
            </View>
            <Text style={[mono, { color: member.locationReady ? colors.success : colors.jail, fontSize: 11 }]}>{member.locationReady ? 'GPS' : 'NO GPS'}</Text>
            <Text style={[mono, { color: member.connected ? colors.runner : colors.muted, fontSize: 11 }]}>{member.connected ? 'LIVE' : 'AWAY'}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  contentWide: { paddingHorizontal: 28, paddingTop: 8 },
  split: { flexDirection: 'row', alignItems: 'flex-start', gap: 28 },
  identity: { gap: 10, width: '100%', maxWidth: 420 },
  roster: { flex: 1, gap: 14, minWidth: 0 },
  kicker: { ...mono, color: colors.muted, letterSpacing: 2, fontSize: 12 },
  code: { fontSize: 72, letterSpacing: 6, lineHeight: 76 },
  capacity: { color: colors.muted, letterSpacing: 1.4, fontSize: 13, marginTop: -6 },
  row: { flexDirection: 'row', gap: 8 },
  qr: { alignItems: 'flex-start', gap: 8 },
  note: { ...body, color: colors.muted, fontSize: 13, lineHeight: 18 },
  error: { ...bodyMedium, color: colors.hunter },
  summary: { borderTopWidth: hairline, borderColor: colors.line },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 7, borderBottomWidth: hairline, borderColor: colors.line },
  summaryLabel: { ...body, color: colors.muted, fontSize: 14 },
  summaryValue: { color: colors.text, fontSize: 14, textTransform: 'capitalize' },
  block: { gap: 4 },
  teamHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  swatch: { width: 10, height: 10 },
  teamTitle: { fontSize: 22, flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  player: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: hairline,
    borderColor: colors.line,
    paddingVertical: 6,
  },
  playerCol: { width: '49%' },
  request: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8 },
  footer: {
    borderTopWidth: hairline,
    borderColor: colors.line,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: colors.bg,
  },
})
