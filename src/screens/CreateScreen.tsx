import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GameError, configureMatchOptions, createGame } from '@/api/game'
import { AvatarPicker } from '@/components/AvatarPicker'
import { GameMap } from '@/maps/GameMap'
import { PowerUpRules } from '@/components/powerups'
import { Button, CheckRow, Disclosure, Field, NavButton, SectionLabel, Segmented, Slider, Stepper } from '@/components/ui'
import { DEFAULTS, LIMITS, type LatLng, type PingStart } from '@/domain'
import { SAFETY_RULES } from '@/content/rules'
import { destinationPoint, haversineMeters } from '@/lib/geo'
import { MODIFIER_DEFAULTS, modifiersAreDefault, pingScheduleLabel } from '@/lib/modifiers'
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
  const [pick, setPick] = useState<'center' | 'jail' | 'site'>('center')
  const [powerupsEnabled, setPowerupsEnabled] = useState(MODIFIER_DEFAULTS.powerupsEnabled)
  const [sites, setSites] = useState<LatLng[]>([])
  const [pingStart, setPingStart] = useState<PingStart>(MODIFIER_DEFAULTS.pingStart)
  const [pingMinutes, setPingMinutes] = useState(MODIFIER_DEFAULTS.pingStartMinutes)
  const [pingCaptures, setPingCaptures] = useState(MODIFIER_DEFAULTS.pingStartCaptures)
  const [firstAfter, setFirstAfter] = useState(MODIFIER_DEFAULTS.firstAfterSeconds)
  const [spawnPercent, setSpawnPercent] = useState(MODIFIER_DEFAULTS.spawnPercent)
  const [maxUses, setMaxUses] = useState(MODIFIER_DEFAULTS.maxUses)
  const [agree, setAgree] = useState(false)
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
      const here = { latitude: fix.latitude, longitude: fix.longitude }
      const north = destinationPoint(here.latitude, here.longitude, 40, 0)
      setCenter(here)
      setJail({ latitude: north.lat, longitude: north.lng })
      setFocus((value) => value + 1)
    })
  }, [])

  function onPick(point: LatLng) {
    if (pick === 'site' && powerupsEnabled && center) {
      const boundary = haversineMeters(center.latitude, center.longitude, point.latitude, point.longitude)
      const jailDistance = jail ? haversineMeters(jail.latitude, jail.longitude, point.latitude, point.longitude) : Infinity
      if (boundary > radiusM) {
        setError('That pickup is outside the boundary.')
        return
      }
      if (jail && jailDistance <= 25) {
        setError('That pickup is inside the jail.')
        return
      }
      setSites((current) => (current.length >= 8 ? current : [...current, point]))
      setError(null)
      return
    }
    if (pick === 'jail' && mode === 'classic') setJail(point)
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
      const custom = !modifiersAreDefault({
        powerupsEnabled,
        pingStart,
        pingStartMinutes: pingMinutes,
        pingStartCaptures: pingCaptures,
        firstAfterSeconds: firstAfter,
        checkSeconds: MODIFIER_DEFAULTS.checkSeconds,
        spawnPercent,
        minGapSeconds: MODIFIER_DEFAULTS.minGapSeconds,
        maxOnMap: MODIFIER_DEFAULTS.maxOnMap,
        ttlSeconds: MODIFIER_DEFAULTS.ttlSeconds,
        collectRadiusM: MODIFIER_DEFAULTS.collectRadiusM,
        maxUses,
        siteCount: sites.length,
      })
      if (custom) {
        await configureMatchOptions(state.game.code, {
          powerupsEnabled,
          sites: sites.map((site) => ({ lat: site.latitude, lng: site.longitude, safe: true as const })),
          pingStart,
          pingStartMinutes: pingMinutes,
          pingStartCaptures: pingCaptures,
          firstAfterSeconds: firstAfter,
          checkSeconds: MODIFIER_DEFAULTS.checkSeconds,
          spawnPercent,
          minGapSeconds: MODIFIER_DEFAULTS.minGapSeconds,
          maxOnMap: MODIFIER_DEFAULTS.maxOnMap,
          ttlSeconds: MODIFIER_DEFAULTS.ttlSeconds,
          collectRadiusM: MODIFIER_DEFAULTS.collectRadiusM,
          maxUses,
        })
      }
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

  const canLaunch = agree && !busy && nicknameValue.trim().length >= 2 && Boolean(center && jail)
  const hint =
    mode === 'infection'
      ? 'Tap the map to set the boundary. Infection has no jail.'
      : pick === 'jail'
        ? 'Tap the map to place jail. The orange boundary stays where it is.'
        : 'Tap the map to set the boundary center.'

  const map = (
    <View style={wide ? styles.mapWide : { height: mapHeight }}>
      <GameMap
        center={center ?? { latitude: 20, longitude: 0 }}
        radiusM={radiusM}
        jail={mode === 'classic' && center ? jail : null}
        me={center ? { ...center, color: colors.mapYou } : null}
        pickMode={pick === 'site' ? null : pick}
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
        <Text style={styles.hint}>{center ? hint : 'Allow location, or tap the map to drop the boundary.'}</Text>
        <View style={styles.toolRow}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: pick === 'center' }} onPress={() => setPick('center')} style={[styles.tool, pick === 'center' && styles.toolBoundary]}>
            <Text style={[display, styles.toolLabel, pick === 'center' && { color: colors.ink }]}>Boundary</Text>
          </Pressable>
          {mode === 'classic' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: pick === 'jail', disabled: !center }}
              disabled={!center}
              onPress={() => setPick('jail')}
              style={[styles.tool, pick === 'jail' && styles.toolJail, !center && { opacity: 0.4 }]}
            >
              <Text style={[display, styles.toolLabel, pick === 'jail' && { color: colors.ink }]}>Jail</Text>
            </Pressable>
          ) : null}
          {powerupsEnabled ? (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: pick === 'site' }} onPress={() => setPick('site')} style={[styles.tool, pick === 'site' && styles.toolBoundary]}>
              <Text style={[display, styles.toolLabel, pick === 'site' && { color: colors.ink }]}>Pickup</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={useHere} style={styles.tool}>
            <Text style={[display, styles.toolLabel]}>{pick === 'jail' && mode === 'classic' ? 'Jail here' : 'Center here'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  )

  const form = (
    <View style={styles.form}>
      <Text style={styles.kicker}>MATCH SETUP</Text>
      <Text style={[display, styles.title]}>Create a game</Text>

      <SectionLabel index="01" title="Game mode" hint="Choose how a tag resolves." />
      <View style={styles.modes}>
        <ModeCard
          title="Classic"
          body="Tagged runners go to jail. A free runner can hold Jailbreak."
          selected={mode === 'classic'}
          onPress={() => setMode('classic')}
        />
        <ModeCard
          title="Infection"
          body="A confirmed tag turns that runner into a hunter. No jail."
          selected={mode === 'infection'}
          onPress={() => {
            setMode('infection')
            setPick('center')
          }}
        />
      </View>

      <SectionLabel index="02" title="Playing area" hint="The orange circle is the field. Yellow is jail, and only in Classic." />
      <Text style={[mono, styles.coord]}>{center ? `${center.latitude.toFixed(5)}, ${center.longitude.toFixed(5)}` : 'BOUNDARY NOT SET'}</Text>
      {mode === 'classic' ? (
        <Text style={[mono, styles.coord]}>{jail ? `JAIL ${jail.latitude.toFixed(5)}, ${jail.longitude.toFixed(5)}` : 'JAIL NOT SET'}</Text>
      ) : (
        <Text style={styles.note}>Infection has no jail. A default point is still stored for the match record.</Text>
      )}
      <Slider label="Radius" value={radiusM} min={LIMITS.radiusMin} max={LIMITS.radiusMax} step={10} onChange={setRadiusM} format={(value) => `${value} m`} />

      <SectionLabel index="03" title="Team" />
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

      <SectionLabel index="04" title="Match rules" />
      <Stepper label="Head start" value={headStart} min={0} max={600} step={30} onChange={setHeadStart} format={formatSpan} />
      <Stepper label="Hunt length" value={duration} min={300} max={5400} step={60} onChange={setDuration} format={formatSpan} />
      {mode === 'classic' ? (
        <CheckRow label="Jailbreak enabled" checked={jailbreak} onPress={() => setJailbreak((value) => !value)} />
      ) : (
        <Text style={styles.note}>Infection has no jail. A confirmed tag turns that runner into a hunter.</Text>
      )}
      <SectionLabel index="05" title="Power-ups" hint="Off by default. The match plays exactly as before until you turn this on." />
      <CheckRow label="Power-ups enabled" checked={powerupsEnabled} onPress={() => setPowerupsEnabled((value) => !value)} />
      {powerupsEnabled ? (
        <>
          <PowerUpRules />
          <Text style={styles.note}>
            Tap Pickup, then the map, to mark public safe points. Spawning stays off until at least one point is saved. {sites.length} marked.
          </Text>
          {sites.map((site, index) => (
            <Pressable key={`${site.latitude}-${site.longitude}`} onPress={() => setSites((current) => current.filter((_, item) => item !== index))} style={styles.reviewRow}>
              <Text style={[mono, styles.reviewValue]}>{site.latitude.toFixed(5)}, {site.longitude.toFixed(5)}</Text>
              <Text style={styles.reviewLabel}>Remove</Text>
            </Pressable>
          ))}
          <Text style={styles.note}>I confirm each marked point is publicly accessible and safe to reach on foot.</Text>
          <Slider label="First pickup after" value={firstAfter} min={60} max={600} step={30} onChange={setFirstAfter} format={(value) => `${Math.round(value / 60)} min`} />
          <Slider label="Spawn chance" value={spawnPercent} min={10} max={70} step={5} onChange={setSpawnPercent} format={(value) => `${value}%`} />
          <Stepper label="Uses per player" value={maxUses} min={1} max={3} step={1} onChange={setMaxUses} />
        </>
      ) : null}
      <SectionLabel title="First reveal" hint={pingScheduleLabel({ pingStart, pingStartMinutes: pingMinutes, pingStartCaptures: pingCaptures })} />
      <Segmented
        value={pingStart}
        onChange={setPingStart}
        options={[
          { value: 'default', label: 'Standard' },
          { value: 'hunters_released', label: 'Release' },
          { value: 'after_minutes', label: 'Minutes' },
          { value: 'after_captures', label: 'Captures' },
        ]}
      />
      {pingStart === 'after_minutes' ? <Stepper label="Active minutes" value={pingMinutes} min={1} max={20} step={1} onChange={setPingMinutes} /> : null}
      {pingStart === 'after_captures' ? <Stepper label="Confirmed captures" value={pingCaptures} min={1} max={15} step={1} onChange={setPingCaptures} /> : null}
      <Disclosure title="Advanced rules">
        <Slider label="Ping every" value={pingEvery} min={30} max={180} step={15} onChange={setPingEvery} format={(value) => `${value}s`} />
        <Slider label="Uncertainty" value={pingRadius} min={15} max={100} step={5} onChange={setPingRadius} format={(value) => `${value} m`} />
        {mode === 'classic' ? <Stepper label="Jailbreak hold" value={hold} min={3} max={20} step={1} onChange={setHold} format={(value) => `${value}s`} /> : null}
      </Disclosure>

      <SectionLabel index="06" title="Review and launch" hint="This opens the lobby. The hunt starts when the host presses Start." />
      <Review
        rows={[
          ['Mode', mode],
          ['You', `${role} · ${nicknameValue.trim() || 'unnamed'}`],
          ['Boundary', center ? `${radiusM} m` : 'Not set'],
          ['Hunters', String(hunterCount)],
          ['Players', `up to ${maxPlayers}`],
          ['Head start', formatSpan(headStart)],
          ['Length', formatSpan(duration)],
          ['Jailbreak', mode === 'classic' && jailbreak ? `On · ${hold}s` : 'Off'],
          ['Power-ups', powerupsEnabled ? `${sites.length} safe points` : 'Off'],
          ['First reveal', pingStart === 'default' ? 'Standard' : pingStart.replace('_', ' ')],
        ]}
      />
      {SAFETY_RULES.slice(0, 2).map((rule) => (
        <Text key={rule} style={styles.note}>
          {rule}
        </Text>
      ))}
      <CheckRow label="I agree to the boundary and the safety rules." checked={agree} onPress={() => setAgree((value) => !value)} />
      {!canLaunch ? (
        <Text style={styles.note}>
          {!center || !jail ? 'Set the playing area on the map.' : nicknameValue.trim().length < 2 ? 'Add a nickname of at least 2 characters.' : 'Agree to the safety rules to create the match.'}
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

function ModeCard({ title, body: copy, selected, onPress }: { title: string; body: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.mode, selected && styles.modeOn]}>
      <Text style={[display, styles.modeTitle, selected && { color: colors.primary }]}>{title}</Text>
      <Text style={styles.modeBody}>{copy}</Text>
    </Pressable>
  )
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
  toolJail: { backgroundColor: colors.jail, borderColor: colors.jail },
  toolLabel: { color: colors.text, fontSize: 14, letterSpacing: 0.6 },
  form: { padding: 18, gap: 12 },
  kicker: { ...mono, color: colors.primary, fontSize: 12, letterSpacing: 1.6 },
  title: { fontSize: 40, lineHeight: 42, marginTop: -4 },
  modes: { gap: 8 },
  mode: { borderWidth: hairline, borderColor: colors.line, backgroundColor: colors.surface, padding: 14, gap: 4 },
  modeOn: { borderColor: colors.primary, backgroundColor: '#24140F' },
  modeTitle: { fontSize: 22 },
  modeBody: { ...body, color: colors.muted, fontSize: 14, lineHeight: 20 },
  coord: { color: colors.text, fontSize: 13, letterSpacing: 0.4 },
  note: { ...body, color: colors.muted, lineHeight: 20, fontSize: 14 },
  error: { ...bodyMedium, color: colors.hunter },
  review: { borderTopWidth: hairline, borderColor: colors.line },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderBottomWidth: hairline, borderColor: colors.line },
  reviewLabel: { ...body, color: colors.muted, fontSize: 14 },
  reviewValue: { color: colors.text, fontSize: 14, textTransform: 'capitalize', flexShrink: 1, textAlign: 'right' },
})
