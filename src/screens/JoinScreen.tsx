import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { GameError, joinGame } from '@/api/game'
import { Button, Field, Screen } from '@/components/ui'
import { AVATARS } from '@/domain'
import { SAFETY_RULES } from '@/content/rules'
import { ensureForeground } from '@/location/service'
import { usePreferences } from '@/store/preferences'
import { body, colors, display } from '@/theme'

export function JoinScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ code?: string }>()
  const prefs = usePreferences()
  const [code, setCode] = useState(typeof params.code === 'string' ? params.code.toUpperCase() : '')
  const [nickname, setNickname] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<string | null>(null)
  const [agree, setAgree] = useState(false)
  const [location, setLocation] = useState('Not checked')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const nicknameValue = nickname ?? prefs.nickname
  const avatarValue = avatar ?? (prefs.avatar || 'wolf')

  async function requestLocation() {
    const result = await ensureForeground()
    setLocation(result === 'granted' ? 'Location ready' : 'Location blocked')
  }

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      await prefs.update({ nickname: nicknameValue.trim(), avatar: avatarValue })
      const result = await joinGame(code.trim(), nicknameValue.trim(), avatarValue)
      if ('pending' in result) {
        setPending(result.message)
        return
      }
      router.replace(`/game/${result.game.code}`)
    } catch (caught) {
      setError(caught instanceof GameError ? caught.message : 'Could not join')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!pending) return
    const id = setInterval(() => {
      void joinGame(code.trim(), nicknameValue.trim(), avatarValue)
        .then((result) => {
          if (!('pending' in result)) router.replace(`/game/${result.game.code}`)
        })
        .catch(() => undefined)
    }, 3000)
    return () => clearInterval(id)
  }, [pending, code, nicknameValue, avatarValue, router])

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[display, styles.title]}>Join</Text>
        <Field label="Game code" value={code} onChangeText={(value) => setCode(value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} autoCapitalize="characters" placeholder="ABC123" />
        <Field label="Nickname" value={nicknameValue} onChangeText={setNickname} placeholder="Call sign" />
        <View style={styles.avatars}>
          {AVATARS.map((item) => (
            <Pressable key={item} onPress={() => setAvatar(item)} style={[styles.chip, avatarValue === item && styles.chipOn]}>
              <Text style={[display, { color: avatarValue === item ? '#090D12' : colors.text }]}>{item}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.copy}>
          Precise location is used for the boundary, proximity bands, and approximate hunter pings. It is stored only for this game and deleted within 24 hours. Other players do not receive your live coordinates.
        </Text>
        {SAFETY_RULES.slice(0, 3).map((rule) => (
          <Text key={rule} style={styles.rule}>
            {rule}
          </Text>
        ))}
        <Pressable onPress={() => setAgree((value) => !value)} style={styles.check}>
          <View style={[styles.box, agree && styles.boxOn]} />
          <Text style={styles.copy}>I agree to the boundary and the safety rules.</Text>
        </Pressable>
        <Button label={location} tone="ghost" onPress={() => void requestLocation()} />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {pending ? <Text style={styles.copy}>{pending}</Text> : null}
        <Button label={busy ? 'Joining' : 'Enter lobby'} onPress={() => void submit()} disabled={!agree || nicknameValue.trim().length < 2 || code.trim().length !== 6 || busy} />
        <Button label="Back" tone="ghost" onPress={() => router.back()} />
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  content: { padding: 22, gap: 14, paddingBottom: 40 },
  title: { fontSize: 52 },
  avatars: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.runner },
  copy: { ...body, color: colors.text, fontSize: 15, lineHeight: 22, flex: 1 },
  rule: { ...body, color: colors.muted, fontSize: 14, lineHeight: 20 },
  check: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  box: { width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: colors.primary },
  boxOn: { backgroundColor: colors.primary },
  error: { ...body, color: colors.hunter },
})
