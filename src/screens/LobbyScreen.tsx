import { useState } from 'react'
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import {
  GameError,
  approveJoin,
  endGame,
  randomizeHunters,
  rejectJoin,
  removeMember,
  setMemberRole,
  startGame,
  transferHost,
} from '@/api/game'
import { Avatar, Banner, Button, Screen, Sheet } from '@/components/ui'
import { QRCodeView } from '@/components/QRCode'
import type { Member } from '@/domain'
import { invitationUrl } from '@/env'
import { useGameStore } from '@/store/game'
import { body, colors, display, roleColor } from '@/theme'
import type { BackgroundPermission, ForegroundPermission } from '@/location/types'

export function LobbyScreen({
  foreground,
  background,
}: {
  foreground: ForegroundPermission
  background: BackgroundPermission
}) {
  const router = useRouter()
  const state = useGameStore((store) => store.state)
  const apply = useGameStore((store) => store.apply)
  const [error, setError] = useState<string | null>(null)
  const [player, setPlayer] = useState<Member | null>(null)
  const [copied, setCopied] = useState(false)
  if (!state) return null
  const code = state.game.code
  const url = invitationUrl(code)
  const hunters = state.members.filter((member) => member.role === 'hunter').length
  const runners = state.members.filter((member) => member.role === 'runner').length
  const canStart = hunters === state.game.hunterCount && runners >= 1

  async function run(action: () => Promise<typeof state | void>) {
    setError(null)
    try {
      const next = await action()
      if (next) apply(next)
    } catch (caught) {
      setError(caught instanceof GameError ? caught.message : 'That did not work')
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.kicker}>Lobby</Text>
        <Text style={[display, styles.code]}>{code}</Text>
        <Text style={styles.meta}>
          {state.members.length}/{state.game.maxPlayers} players · {state.game.mode} · {hunters}/{state.game.hunterCount} hunters
        </Text>
        <View style={styles.qr}>
          <QRCodeView value={url} />
        </View>
        <View style={styles.row}>
          <Button
            label={copied ? 'Copied' : 'Copy link'}
            tone="ghost"
            onPress={() => {
              void Clipboard.setStringAsync(url)
              setCopied(true)
            }}
          />
          <Button label="Share" onPress={() => void Share.share({ message: `Join my HUNT game ${code}\n${url}` })} />
        </View>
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
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {state.members.map((member) => (
          <Pressable key={member.memberId} onPress={() => state.me.isHost && setPlayer(member)} style={styles.player}>
            <Avatar id={member.avatar} label={member.nickname} />
            <View style={{ flex: 1 }}>
              <Text style={[body, { fontSize: 18 }]}>{member.nickname}{member.isHost ? ' · host' : ''}</Text>
              <Text style={{ color: roleColor(member.role), fontSize: 13, letterSpacing: 1 }}>{member.role.toUpperCase()}</Text>
            </View>
            <Text style={{ color: member.locationReady ? colors.success : colors.jail }}>{member.locationReady ? 'GPS' : 'NO GPS'}</Text>
            <Text style={{ color: member.connected ? colors.runner : colors.muted }}>{member.connected ? 'LIVE' : 'AWAY'}</Text>
          </Pressable>
        ))}
        {state.me.isHost ? (
          <View style={styles.stack}>
            <Button label="Randomize hunters" tone="ghost" onPress={() => void run(() => randomizeHunters(code))} />
            <Button label={canStart ? 'Start game' : 'Assign roles to start'} onPress={() => void run(() => startGame(code))} disabled={!canStart} />
            <Button label="End lobby" tone="ghost" onPress={() => void run(async () => { await endGame(code); router.replace('/') })} />
          </View>
        ) : null}
        {state.joinRequests.map((request) => (
          <View key={request.id} style={styles.player}>
            <Text style={[body, { flex: 1 }]}>{request.nickname} wants in</Text>
            <Button label="Allow" onPress={() => void run(() => approveJoin(code, request.id))} />
            <Button label="No" tone="ghost" onPress={() => void run(() => rejectJoin(code, request.id))} />
          </View>
        ))}
      </ScrollView>
      <Sheet visible={Boolean(player)} title={player?.nickname ?? ''} onClose={() => setPlayer(null)}>
        {player ? (
          <View style={styles.stack}>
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

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12, paddingBottom: 40 },
  kicker: { ...body, color: colors.muted, letterSpacing: 2, textTransform: 'uppercase' },
  code: { fontSize: 64, letterSpacing: 8 },
  meta: { ...body, color: colors.muted },
  qr: { alignItems: 'center', marginVertical: 8 },
  row: { flexDirection: 'row', gap: 8 },
  player: {
    minHeight: 68,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stack: { gap: 10 },
  error: { ...body, color: colors.hunter },
})
