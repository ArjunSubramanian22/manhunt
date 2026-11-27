import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { GameError, createGame } from '@/api/game'
import { GameMap } from '@/maps/GameMap'
import { Button, Field, Screen, Segmented, Stepper } from '@/components/ui'
import { AVATARS, DEFAULTS, LIMITS, type LatLng } from '@/domain'
import { SAFETY_RULES } from '@/content/rules'
import { destinationPoint } from '@/lib/geo'
import { readCurrentFix } from '@/location/service'
import { usePreferences } from '@/store/preferences'
import { body, colors, display } from '@/theme'

export function CreateScreen() {
  const router = useRouter()
  const prefs = usePreferences()
  const [nickname, setNickname] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<string | null>(null)
  const [mode, setMode] = useState<'classic' | 'infection'>(DEFAULTS.mode)
  const [role, setRole] = useState<'hunter' | 'runner' | 'referee'>(DEFAULTS.role)
  const [radiusM, setRadiusM] = useState(DEFAULTS.radiusM)
  const [hunterCount, setHunterCount] = useState(DEFAULTS.hunterCount)
  const [maxPlayers, setMaxPlayers] = useState(DEFAULTS.maxPlayers)
  const [headStart, setHeadStart] = useState(DEFAULTS.headStartSeconds)
  const [duration, setDuration] = useState(DEFAULTS.durationSeconds)
  const [pingEvery, setPingEvery] = useState(DEFAULTS.pingIntervalSeconds)
  const [pingRadius, setPingRadius] = useState(DEFAULTS.pingRadiusM)
  const [jailbreak, setJailbreak] = useState(true)
  const [hold, setHold] = useState(DEFAULTS.jailbreakHoldSeconds)
  const [center, setCenter] = useState<LatLng | null>(null)
  const [jail, setJail] = useState<LatLng | null>(null)
  const [pick, setPick] = useState<'center' | 'jail'>('center')
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [focus, setFocus] = useState(1)

  const nicknameValue = nickname ?? prefs.nickname
  const avatarValue = avatar ?? (prefs.avatar || 'wolf')

  useEffect(() => {
    void readCurrentFix().then((fix) => {
      if (!fix) return
      const here = { latitude: fix.latitude, longitude: fix.longitude }
      const north = destinationPoint(here.latitude, here.longitude, 40, 0)
      setCenter(here)
      setJail({ latitude: north.lat, longitude: north.lng })
      setFocus((value) => value + 1)
    })
  }, [])

  function onPick(point: LatLng) {
    if (pick === 'jail') setJail(point)
    else {
      setCenter(point)
      setFocus((value) => value + 1)
      if (!jail) {
        const north = destinationPoint(point.latitude, point.longitude, 40, 0)
        setJail({ latitude: north.lat, longitude: north.lng })
      }
    }
  }

  async function submit() {
    if (!center || !jail) {
      setError('Set the playing area from your location or by tapping the map.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await prefs.update({ nickname: nicknameValue.trim(), avatar: avatarValue })
      const state = await createGame({
        nickname: nicknameValue.trim(),
        avatar: avatarValue,
        mode,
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
        pingIntervalSeconds: pingEvery,
        pingRadiusM: pingRadius,
        jailbreakEnabled: mode === 'classic' && jailbreak,
        jailbreakHoldSeconds: hold,
      })
      router.replace(`/game/${state.game.code}`)
    } catch (caught) {
      setError(caught instanceof GameError ? caught.message : 'Could not create the game')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen>
      <View style={styles.mapWrap}>
        <GameMap
          center={center ?? { latitude: 20, longitude: 0 }}
          radiusM={radiusM}
          jail={center ? jail : null}
          me={center ? { ...center, color: colors.primary } : null}
          pickMode={pick}
          onPick={onPick}
          focusToken={focus}
          showArena={Boolean(center)}
        />
      </View>
      <ScrollView contentContainerStyle={styles.form}>
        <Text style={[display, styles.title]}>Host</Text>
        <Field label="Nickname" value={nicknameValue} onChangeText={setNickname} />
        <View style={styles.avatars}>
          {AVATARS.map((item) => (
            <Pressable key={item} onPress={() => setAvatar(item)} style={[styles.chip, avatarValue === item && styles.chipOn]}>
              <Text style={[display, { color: avatarValue === item ? '#090D12' : colors.text }]}>{item}</Text>
            </Pressable>
          ))}
        </View>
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
        <Text style={styles.kicker}>Mode</Text>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'classic', label: 'Classic' },
            { value: 'infection', label: 'Infection' },
          ]}
        />
        <View style={styles.row}>
          <Button label={pick === 'center' ? 'Moving boundary' : 'Move boundary'} tone={pick === 'center' ? 'primary' : 'ghost'} onPress={() => setPick('center')} />
          <Button label={pick === 'jail' ? 'Moving jail' : 'Move jail'} tone={pick === 'jail' ? 'jail' : 'ghost'} onPress={() => setPick('jail')} />
        </View>
        <Button
          label="Use my location"
          tone="ghost"
          onPress={() =>
            void readCurrentFix().then((fix) => {
              if (!fix) {
                setError('Location permission is blocked.')
                return
              }
              onPick({ latitude: fix.latitude, longitude: fix.longitude })
              setFocus((value) => value + 1)
            })
          }
        />
        <Stepper label="Radius" value={radiusM} min={LIMITS.radiusMin} max={LIMITS.radiusMax} step={10} onChange={setRadiusM} format={(value) => `${value} m`} />
        <Stepper label="Hunters" value={hunterCount} min={1} max={Math.max(1, maxPlayers - 1)} step={1} onChange={setHunterCount} />
        <Stepper label="Max players" value={maxPlayers} min={2} max={50} step={1} onChange={setMaxPlayers} />
        <Stepper label="Head start" value={headStart} min={0} max={600} step={30} onChange={setHeadStart} format={(value) => `${Math.round(value / 60)} min`} />
        <Stepper label="Hunt length" value={duration} min={300} max={5400} step={60} onChange={setDuration} format={(value) => `${Math.round(value / 60)} min`} />
        <Stepper label="Ping every" value={pingEvery} min={30} max={180} step={15} onChange={setPingEvery} format={(value) => `${value}s`} />
        <Stepper label="Uncertainty" value={pingRadius} min={15} max={100} step={5} onChange={setPingRadius} format={(value) => `${value} m`} />
        {mode === 'classic' ? (
          <>
            <Pressable onPress={() => setJailbreak((value) => !value)} style={styles.check}>
              <View style={[styles.box, jailbreak && styles.boxOn]} />
              <Text style={styles.copy}>Jailbreak enabled</Text>
            </Pressable>
            <Stepper label="Jailbreak hold" value={hold} min={3} max={20} step={1} onChange={setHold} format={(value) => `${value}s`} />
          </>
        ) : (
          <Text style={styles.note}>Infection has no jail. A confirmed tag turns that runner into a hunter.</Text>
        )}
        {SAFETY_RULES.slice(0, 2).map((rule) => (
          <Text key={rule} style={styles.note}>
            {rule}
          </Text>
        ))}
        <Pressable onPress={() => setAgree((value) => !value)} style={styles.check}>
          <View style={[styles.box, agree && styles.boxOn]} />
          <Text style={styles.copy}>I agree to the boundary and the safety rules.</Text>
        </Pressable>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button label={busy ? 'Creating' : 'Open lobby'} onPress={() => void submit()} disabled={!agree || busy || nicknameValue.trim().length < 2 || !center || !jail} />
        <Button label="Back" tone="ghost" onPress={() => router.back()} />
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  mapWrap: { height: 260 },
  form: { padding: 18, gap: 12, paddingBottom: 36 },
  title: { fontSize: 42 },
  kicker: { ...body, color: colors.muted, letterSpacing: 1.3, textTransform: 'uppercase', fontSize: 12 },
  avatars: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, minHeight: 42, justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primary },
  row: { flexDirection: 'row', gap: 8 },
  check: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  box: { width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: colors.primary },
  boxOn: { backgroundColor: colors.primary },
  copy: { ...body, flex: 1, fontSize: 16 },
  note: { ...body, color: colors.muted, lineHeight: 21 },
  error: { ...body, color: colors.hunter },
})
