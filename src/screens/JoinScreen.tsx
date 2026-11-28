import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { GameError, joinGame, joinRequestStatus } from '@/api/game'
import { AvatarPicker } from '@/components/AvatarPicker'
import { CodeInput } from '@/components/CodeInput'
import { Banner, Button, CheckRow, Field, NavButton, Screen, SectionLabel, Spinner } from '@/components/ui'
import { SAFETY_RULES, TRACKING_CONSENT } from '@/content/rules'
import { ensureForeground } from '@/location/service'
import { usePreferences } from '@/store/preferences'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, display, mono, space } from '@/theme'

export function JoinScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ code?: string }>()
  const prefs = usePreferences()
  const { wide } = useViewport()
  const [code, setCode] = useState(typeof params.code === 'string' ? sanitize(params.code) : '')
  const [nickname, setNickname] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<string | null>(null)
  const [agree, setAgree] = useState(false)
  const [tracking, setTracking] = useState(false)
  const [location, setLocation] = useState('Not checked')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempted, setAttempted] = useState(false)

  const nicknameValue = nickname ?? prefs.nickname
  const avatarValue = avatar ?? (prefs.avatar || 'wolf')
  const codeError = (attempted || code.length > 0) && code.length !== 6 ? 'Enter the 6-character room code.' : null
  const nameError = (attempted || nicknameValue.length > 0) && nicknameValue.trim().length < 2 ? 'Use at least 2 characters.' : null
  const ready = agree && tracking && nicknameValue.trim().length >= 2 && code.length === 6 && !busy

  async function requestLocation() {
    const result = await ensureForeground()
    setLocation(result === 'granted' ? 'Location ready' : 'Location blocked')
  }

  async function submit() {
    setAttempted(true)
    if (!ready) return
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
      void joinRequestStatus(code.trim())
        .then((status) => {
          if (status.status === 'rejected') {
            setPending(null)
            setError(status.message ?? 'The host declined this request')
            return
          }
          if (status.status !== 'approved') return
          return joinGame(code.trim(), nicknameValue.trim(), avatarValue).then((result) => {
            if (!('pending' in result)) router.replace(`/game/${result.game.code}`)
          })
        })
        .catch(() => undefined)
    }, 3000)
    return () => clearInterval(id)
  }, [pending, code, nicknameValue, avatarValue, router])

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
          <NavButton label="Back" onPress={() => router.back()} />
          <Text style={styles.kicker}>MATCH ENTRY</Text>
          <Text style={[display, styles.title]}>Join a game</Text>
          <Text style={styles.lead}>Enter the room code from your host. You will land in the lobby, not in the hunt.</Text>

          <View style={styles.block}>
            <SectionLabel index="01" title="Room code" hint="Six letters or numbers. Paste the whole code." />
            <CodeInput value={code} onChange={setCode} autoFocus={!code} />
            <Text style={[mono, styles.codeMeta]}>{code.length}/6</Text>
            {codeError ? <Text style={styles.error}>{codeError}</Text> : null}
          </View>

          <View style={styles.block}>
            <SectionLabel index="02" title="Call sign" />
            <Field
              label="Nickname"
              value={nicknameValue}
              onChangeText={setNickname}
              placeholder="Your name in the lobby"
              error={nameError}
              autoCapitalize="words"
            />
            <Text style={styles.kicker}>Avatar</Text>
            <AvatarPicker value={avatarValue} onChange={setAvatar} />
          </View>

          <View style={styles.block}>
            <SectionLabel index="03" title="Before you enter" />
            <Text style={styles.copy}>{TRACKING_CONSENT} Location is stored only for this game and deleted within 24 hours.</Text>
            {SAFETY_RULES.map((rule) => (
              <Text key={rule} style={styles.rule}>
                {rule}
              </Text>
            ))}
            <Text style={[mono, styles.codeMeta]}>LOCATION · {location.toUpperCase()}</Text>
            <Button label="Check location" tone="secondary" onPress={() => void requestLocation()} />
            <CheckRow label="I agree to the boundary and the safety rules." checked={agree} onPress={() => setAgree((value) => !value)} />
            <CheckRow label="I agree to the live tracking rules." checked={tracking} onPress={() => setTracking((value) => !value)} />
            {attempted && (!agree || !tracking) ? <Text style={styles.error}>Agree to the safety rules and the tracking rules to join.</Text> : null}
          </View>

          {error ? <Banner text={error} /> : null}
          {pending ? (
            <View style={styles.pending}>
              <Text style={[display, { fontSize: 28 }]}>Waiting for the host</Text>
              <Text style={styles.copy}>{pending}</Text>
              <Spinner />
            </View>
          ) : null}
          <Button label={busy ? 'Joining' : 'Join match'} size="lg" onPress={() => void submit()} disabled={!ready} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

function sanitize(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: 36, gap: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  contentWide: { paddingTop: 12, paddingHorizontal: 28 },
  kicker: { ...mono, color: colors.primary, fontSize: 12, letterSpacing: 1.8 },
  title: { fontSize: 48, lineHeight: 50 },
  lead: { ...body, color: colors.muted, fontSize: 16, lineHeight: 23, marginTop: -8 },
  block: { gap: 10 },
  codeMeta: { color: colors.muted, fontSize: 12, letterSpacing: 1.2 },
  copy: { ...body, color: colors.text, fontSize: 15, lineHeight: 22 },
  rule: { ...body, color: colors.muted, fontSize: 14, lineHeight: 20 },
  error: { ...bodyMedium, color: colors.hunter, fontSize: 13 },
  pending: { gap: 10, borderWidth: 1, borderColor: colors.line, padding: 16, backgroundColor: colors.surface },
})
