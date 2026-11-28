import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { BookOpen, Settings } from 'lucide-react-native'
import { GridBackdrop } from '@/components/GridBackdrop'
import { Radar } from '@/components/Radar'
import { Wordmark } from '@/components/Wordmark'
import { Button, Screen, Skeleton, StatusDot } from '@/components/ui'
import { isConfigured, supabaseKeyError } from '@/env'
import { listMyGames } from '@/api/game'
import { useAuth } from '@/auth/AuthProvider'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, mono, space } from '@/theme'

export function HomeScreen() {
  const router = useRouter()
  const auth = useAuth()
  const { width, height, wide } = useViewport()
  const [resumeCode, setResumeCode] = useState<string | null>(null)
  const configured = isConfigured()

  useEffect(() => {
    if (!auth.userId) return
    void listMyGames()
      .then((games) => setResumeCode(games[0]?.code ?? null))
      .catch(() => setResumeCode(null))
  }, [auth.userId])

  const radarSize = height < 700 ? 168 : wide ? 300 : width < 360 ? 188 : 220
  const logoSize = wide ? 88 : width < 360 ? 60 : 76
  const link = connection(configured, auth.ready, auth.userId, auth.error)

  const actions = (
    <View style={styles.actions}>
      <StatusDot color={link.color} label={link.label} />
      {!configured ? (
        <Text style={styles.copy}>
          {supabaseKeyError ||
            'Add your Supabase URL and publishable key, run the SQL migrations, then deploy. Anonymous sign-in has to be turned on. No account screen is shown to players.'}
        </Text>
      ) : (
        <>
          {auth.error ? <Text style={styles.error}>{auth.error}</Text> : null}
          {!auth.ready ? (
            <View style={{ gap: 10 }}>
              <Skeleton height={56} />
              <Skeleton height={48} />
            </View>
          ) : (
            <>
              {resumeCode ? (
                <View style={{ gap: 8 }}>
                  <Text style={[mono, styles.resume]}>IN PROGRESS · {resumeCode}</Text>
                  <Button label="Resume game" tone="secondary" size="lg" onPress={() => router.push(`/game/${resumeCode}`)} disabled={!auth.userId} />
                </View>
              ) : null}
              <Button label="Host a game" size="lg" onPress={() => router.push('/create')} disabled={!auth.userId} />
              <Button label="Join a game" tone="secondary" size="lg" onPress={() => router.push('/join')} disabled={!auth.userId} />
            </>
          )}
        </>
      )}
      <View style={styles.links}>
        <Pressable accessibilityRole="button" onPress={() => router.push('/how-to-play')} style={styles.link}>
          <BookOpen color={colors.text} size={16} strokeWidth={2.2} />
          <Text style={styles.linkText}>How to play</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push('/settings')} style={styles.link}>
          <Settings color={colors.text} size={16} strokeWidth={2.2} />
          <Text style={styles.linkText}>Settings</Text>
        </Pressable>
      </View>
    </View>
  )

  const brand = (
    <View style={[styles.brand, wide && styles.brandWide]}>
      <GridBackdrop />
        <View style={wide ? styles.brandCopyWide : styles.brandCopy}>
          {wide ? (
            <View style={styles.lockup}>
              <Radar size={radarSize} />
              <View style={styles.lockupCopy}>
                <Text style={styles.kicker}>GPS MULTIPLAYER</Text>
                <Wordmark size={logoSize} align="left" />
                <Text style={[styles.tagline, styles.taglineWide]}>THE CITY IS YOUR PLAYGROUND.</Text>
                <Text style={styles.pitch}>Infection. Hunters see runners. Runners never see hunters.</Text>
              </View>
            </View>
          ) : (
            <>
              <Text style={styles.kicker}>GPS MULTIPLAYER</Text>
              <View style={styles.hero}>
                <Radar size={radarSize} />
                <Wordmark size={logoSize} align="center" />
              </View>
              <Text style={styles.tagline}>THE CITY IS YOUR PLAYGROUND.</Text>
              <Text style={styles.pitch}>Infection. Hunters see runners. Runners never see hunters.</Text>
            </>
          )}
        </View>
    </View>
  )

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={[styles.layout, wide && styles.layoutWide]}>
          {brand}
          <View style={[styles.panel, wide && styles.panelWide]}>{actions}</View>
        </View>
      </ScrollView>
    </Screen>
  )
}

function connection(configured: boolean, ready: boolean, userId: string | null, error: string | null) {
  if (!configured) return { label: 'SETUP REQUIRED', color: colors.jail }
  if (!ready) return { label: 'CONNECTING', color: colors.muted }
  if (error || !userId) return { label: 'OFFLINE', color: colors.hunter }
  return { label: 'ONLINE', color: colors.success }
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1 },
  layout: { flexGrow: 1 },
  layoutWide: { flexDirection: 'row', minHeight: '100%' },
  brand: { overflow: 'hidden', paddingHorizontal: 22, paddingTop: 18, paddingBottom: 8 },
  brandWide: { flex: 1.15, justifyContent: 'center', paddingHorizontal: 64, paddingVertical: 48, borderRightWidth: 1, borderRightColor: colors.line },
  brandCopy: { alignItems: 'center', gap: 8 },
  brandCopyWide: { alignItems: 'flex-start', maxWidth: 760 },
  lockup: { flexDirection: 'row', alignItems: 'center', gap: 28 },
  lockupCopy: { flexShrink: 1, gap: 14 },
  hero: { alignItems: 'center', marginTop: 4 },
  kicker: { ...mono, color: colors.primary, fontSize: 12, letterSpacing: 2.2 },
  tagline: {
    ...bodyMedium,
    color: colors.text,
    fontSize: 13,
    letterSpacing: 1.6,
    textAlign: 'center',
    marginTop: 8,
  },
  taglineWide: { fontSize: 18, letterSpacing: 2.4, textAlign: 'left', marginTop: 4 },
  pitch: { ...body, color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 6 },
  panel: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 28, justifyContent: 'flex-end', flexGrow: 1 },
  panelWide: { flex: 0.85, justifyContent: 'center', paddingHorizontal: 56, paddingVertical: 48, maxWidth: 560 },
  actions: { gap: 12, width: '100%', maxWidth: 460 },
  resume: { color: colors.muted, fontSize: 12, letterSpacing: 1.4 },
  links: { flexDirection: 'row', gap: 8, marginTop: space.xs },
  link: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.line,
  },
  linkText: { ...body, color: colors.text, fontSize: 14 },
  copy: { ...body, color: colors.muted, fontSize: 15, lineHeight: 22 },
  error: { ...bodyMedium, color: colors.hunter, fontSize: 14, lineHeight: 20 },
})
