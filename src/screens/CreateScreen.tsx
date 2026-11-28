import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GameError, createGame } from '@/api/game'
import { AvatarPicker } from '@/components/AvatarPicker'
import { GameMap } from '@/maps/GameMap'
import { Button, CheckRow, Field, NavButton, SectionLabel, Segmented, Slider, Stepper } from '@/components/ui'
import { DEFAULTS, LIMITS, type LatLng } from '@/domain'
import { SAFETY_RULES, TRACKING_CONSENT } from '@/content/rules'
import { destinationPoint } from '@/lib/geo'
import { formatSpan } from '@/lib/time'
import { readCurrentFix } from '@/location/service'
import { usePreferences } from '@/store/preferences'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, display, hairline, mono } from '@/theme'

export function CreateScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height, wide } = useViewport()
  const prefs = usePreferences()
  const [nickname, setNickname] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<string | null>(null)
  const [role, setRole] = useState<'hunter' | 'runner' | 'referee'>(DEFAULTS.role)
  const [radiusM, setRadiusM] = useState(DEFAULTS.radiusM)
  const [hunterCount, setHunterCount] = useState(DEFAULTS.hunterCount)
  const [maxPlayers, setMaxPlayers] = useState(DEFAULTS.maxPlayers)
  const [headStart, setHeadStart] = useState(DEFAULTS.headStartSeconds)
  const [duration, setDuration] = useState(DEFAULTS.durationSeconds)
  const [center, setCenter] = useState<LatLng | null>(null)
  const [agree, setAgree] = useState(false)
  const [tracking, setTracking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [focus, setFocus] = useState(1)
  const [toolsHeight, setToolsHeight] = useState(108)

  const nicknameValue = nickname ?? prefs.nickname
  const avatarValue = avatar ?? (prefs.avatar || 'wolf')
  const mapHeight = Math.max(230, Math.min(420, Math.round(height * 0.4)))

  useEffect(() => {
    void readCurrentFix().then((fix) => {
      if (!fix) return
      setCenter({ latitude: fix.latitude, longitude: fix.longitude })
      setFocus((value) => value + 1)
    })
  }, [])

  function onPick(point: LatLng) {
    setCenter(point)
    setError(null)
  }

  async function submit() {
    if (!center) {
      setError('Set the playing area from your location or by tapping the map.')
      return
    }
    if (!tracking) {
      setError('Agree to the live tracking rules before creating the match.')
      return
    }
    const jail = storedJail(center)
    setBusy(true)
    setError(null)
    try {
      await prefs.update({ nickname: nicknameValue.trim(), avatar: avatarValue })
      const state = await createGame({
        nickname: nicknameValue.trim(),
        avatar: avatarValue,
        mode: 'infection',
        role,
        centerLat: center.latitude,
        centerLng: center.longitude,
        radiusM,
        jailLat: jail.latitude,
        jailLng: jail.longitude,
        hunterCount,
        maxPlayers,
        headStartSeconds: headStart,
        durationSeconds: duration,
        pingIntervalSeconds: DEFAULTS.pingIntervalSeconds,
        pingRadiusM: DEFAULTS.pingRadiusM,
        jailbreakEnabled: false,
        jailbreakHoldSeconds: DEFAULTS.jailbreakHoldSeconds,
      })
      router.replace(`/game/${state.game.code}`)
    } catch (caught) {
      setError(caught instanceof GameError ? caught.message : 'Could not create the game')
    } finally {
      setBusy(false)
    }
  }

  function useHere() {
    void readCurrentFix().then((fix) => {
      if (!fix) {
        setError('Location permission is blocked.')
        return
      }
      onPick({ latitude: fix.latitude, longitude: fix.longitude })
      setFocus((value) => value + 1)
    })
  }

  const canLaunch = agree && tracking && !busy && nicknameValue.trim().length >= 2 && Boolean(center)

  const map = (
    <View style={wide ? styles.mapWide : { height: mapHeight }}>
      <GameMap
        center={center ?? { latitude: 20, longitude: 0 }}
        radiusM={radiusM}
        me={center ? { ...center, color: colors.mapYou } : null}
        pickMode="center"
        onPick={onPick}
        focusToken={focus}
        showArena={Boolean(center)}
        controlAnchor="top"
        chromeInsetTop={insets.top + 56}
        chromeInsetBottom={toolsHeight + 8}
        onRecenter={() => setFocus((value) => value + 1)}
      />
      <View style={[styles.mapTop, { top: insets.top + 8 }]}>
        <NavButton label="Back" onPress={() => router.back()} />
      </View>
      <View
        style={styles.mapTools}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.height)
          setToolsHeight((current) => (Math.abs(current - next) > 2 ? next : current))
        }}
      >
        <Text style={styles.hint}>{center ? 'Tap the map to move the orange boundary.' : 'Allow location, or tap the map to drop the boundary.'}</Text>
        <View style={styles.toolRow}>
          <Pressable accessibilityRole="button" onPress={useHere} style={[styles.tool, styles.toolBoundary]}>
            <Text style={[display, styles.toolLabel, { color: colors.ink }]}>Center here</Text>
          </Pressable>
        </View>
      </View>
    </View>
  )

  const form = (
    <View style={styles.form}>
      <Text style={styles.kicker}>MATCH SETUP</Text>
      <Text style={[display, styles.title]}>Create a game</Text>
      <Text style={styles.note}>
        Infection is the only mode. A confirmed tag turns that runner into a hunter and the match continues. Hunters win when no runners remain. Runners win if one survives the timer.
      </Text>

      <SectionLabel index="01" title="Playing area" hint="The orange circle is the field." />
      <Text style={[mono, styles.coord]}>{center ? `${center.latitude.toFixed(5)}, ${center.longitude.toFixed(5)}` : 'BOUNDARY NOT SET'}</Text>
      <Slider label="Radius" value={radiusM} min={LIMITS.radiusMin} max={LIMITS.radiusMax} step={10} onChange={setRadiusM} format={(value) => `${value} m`} />

      <SectionLabel index="02" title="Team" />
      <Field label="Nickname" value={nicknameValue} onChangeText={setNickname} placeholder="Your name in the lobby" />
      <Text style={styles.kicker}>Avatar</Text>
      <AvatarPicker value={avatarValue} onChange={setAvatar} />
      <Text style={styles.kicker}>You play as</Text>
      <Segmented
        value={role}
        onChange={setRole}
        options={[
          { value: 'runner', label: 'Runner' },
          { value: 'hunter', label: 'Hunter' },
          { value: 'referee', label: 'Referee' },
        ]}
      />
      <Stepper label="Hunters" value={hunterCount} min={1} max={Math.max(1, maxPlayers - 1)} step={1} onChange={setHunterCount} />
      <Stepper label="Max players" value={maxPlayers} min={2} max={50} step={1} onChange={setMaxPlayers} />

      <SectionLabel index="03" title="Match clock" />
      <Stepper label="Head start" value={headStart} min={0} max={600} step={30} onChange={setHeadStart} format={formatSpan} />
      <Stepper label="Hunt length" value={duration} min={300} max={5400} step={60} onChange={setDuration} format={formatSpan} />
      <Text style={styles.note}>During the head start, hunters cannot see runners. After it ends, hunters see live runner locations. Runners never see hunters.</Text>

      <SectionLabel index="04" title="Review and launch" hint="This opens the lobby. The hunt starts when the host presses Start." />
      <Review
        rows={[
          ['Mode', 'Infection'],
          ['You', `${role} · ${nicknameValue.trim() || 'unnamed'}`],
          ['Boundary', center ? `${radiusM} m` : 'Not set'],
          ['Hunters', String(hunterCount)],
          ['Players', `up to ${maxPlayers}`],
          ['Head start', formatSpan(headStart)],
          ['Length', formatSpan(duration)],
        ]}
      />
      {SAFETY_RULES.slice(0, 3).map((rule) => (
        <Text key={rule} style={styles.note}>
          {rule}
        </Text>
      ))}
      <Text style={styles.note}>{TRACKING_CONSENT}</Text>
      <CheckRow label="I agree to the boundary and the safety rules." checked={agree} onPress={() => setAgree((value) => !value)} />
      <CheckRow label="I agree to the live tracking rules." checked={tracking} onPress={() => setTracking((value) => !value)} />
      {!canLaunch ? (
        <Text style={styles.note}>
          {!center ? 'Set the playing area on the map.' : nicknameValue.trim().length < 2 ? 'Add a nickname of at least 2 characters.' : 'Agree to the safety rules and the tracking rules.'}
        </Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button label={busy ? 'Creating' : 'Create match'} size="lg" onPress={() => void submit()} disabled={!canLaunch} />
    </View>
  )

  return (
    <View style={styles.root}>
      {wide ? (
        <View style={styles.split}>
          {map}
          <ScrollView style={styles.side} contentContainerStyle={{ paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled">
            {form}
          </ScrollView>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {map}
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled">
            {form}
          </ScrollView>
        </View>
      )}
    </View>
  )
}

function storedJail(center: LatLng): LatLng {
  const north = destinationPoint(center.latitude, center.longitude, 40, 0)
  return { latitude: north.lat, longitude: north.lng }
}

function Review({ rows }: { rows: [string, string][] }) {
  return (
    <View style={styles.review}>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.reviewRow}>
          <Text style={styles.reviewLabel}>{label}</Text>
          <Text style={[mono, styles.reviewValue]}>{value}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  split: { flex: 1, flexDirection: 'row' },
  mapWide: { flex: 1.35 },
  side: { width: 440, maxWidth: '42%', borderLeftWidth: hairline, borderLeftColor: colors.line },
  mapTop: { position: 'absolute', left: 12, zIndex: 3, backgroundColor: 'rgba(9,11,14,0.82)', paddingRight: 8 },
  mapTools: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 8, zIndex: 3 },
  hint: { ...bodyMedium, color: colors.ink, backgroundColor: 'rgba(245,247,250,0.94)', paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, lineHeight: 18 },
  toolRow: { flexDirection: 'row', gap: 8 },
  tool: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: hairline,
    borderColor: colors.lineStrong,
    paddingHorizontal: 6,
  },
  toolBoundary: { backgroundColor: colors.primary, borderColor: colors.primary },
  toolLabel: { color: colors.text, fontSize: 14, letterSpacing: 0.6 },
  form: { padding: 18, gap: 12 },
  kicker: { ...mono, color: colors.primary, fontSize: 12, letterSpacing: 1.6 },
  title: { fontSize: 40, lineHeight: 42, marginTop: -4 },
  coord: { color: colors.text, fontSize: 13, letterSpacing: 0.4 },
  note: { ...body, color: colors.muted, lineHeight: 20, fontSize: 14 },
  error: { ...bodyMedium, color: colors.hunter },
  review: { borderTopWidth: hairline, borderColor: colors.line },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderBottomWidth: hairline, borderColor: colors.line },
  reviewLabel: { ...body, color: colors.muted, fontSize: 14 },
  reviewValue: { color: colors.text, fontSize: 14, textTransform: 'capitalize', flexShrink: 1, textAlign: 'right' },
})
