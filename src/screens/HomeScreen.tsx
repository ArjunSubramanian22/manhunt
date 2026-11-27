import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Radar } from '@/components/Radar'
import { Button, Screen, Spinner } from '@/components/ui'
import { isConfigured, supabaseKeyError } from '@/env'
import { listMyGames } from '@/api/game'
import { useAuth } from '@/auth/AuthProvider'
import { body, colors, display } from '@/theme'

export function HomeScreen() {
  const router = useRouter()
  const auth = useAuth()
  const [resumeCode, setResumeCode] = useState<string | null>(null)

  useEffect(() => {
    if (!auth.userId) return
    void listMyGames()
      .then((games) => setResumeCode(games[0]?.code ?? null))
      .catch(() => setResumeCode(null))
  }, [auth.userId])

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.screen}>
      <View style={styles.hero}>
        <Radar size={220} />
        <Text style={[display, styles.logo]}>HUNT</Text>
        <Text style={styles.tag}>Outdoor pursuit</Text>
      </View>
      {!isConfigured() ? (
        <View style={styles.stack}>
          <Text style={styles.copy}>
            {supabaseKeyError ||
              'Add your Supabase URL and publishable key, run the SQL migrations, then deploy. Anonymous sign-in has to be turned on. No account screen is shown to players.'}
          </Text>
          <Button label="How to play" tone="ghost" onPress={() => router.push('/how-to-play')} />
        </View>
      ) : (
        <View style={styles.stack}>
          {auth.error ? <Text style={styles.error}>{auth.error}</Text> : null}
          {!auth.ready ? <Spinner /> : null}
          {resumeCode ? (
            <Button label={`Rejoin ${resumeCode}`} onPress={() => router.push(`/game/${resumeCode}`)} disabled={!auth.userId} />
          ) : null}
          <Button label="Host game" onPress={() => router.push('/create')} disabled={!auth.userId} />
          <Button label="Join game" tone="ghost" onPress={() => router.push('/join')} disabled={!auth.userId} />
          <View style={styles.links}>
            <Pressable onPress={() => router.push('/how-to-play')}>
              <Text style={styles.link}>How to play</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/settings')}>
              <Text style={styles.link}>Settings</Text>
            </Pressable>
          </View>
        </View>
      )}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, paddingHorizontal: 22, justifyContent: 'space-between', paddingBottom: 28 },
  hero: { alignItems: 'center', marginTop: 12 },
  logo: { fontSize: 84, letterSpacing: 10, marginTop: -18 },
  tag: { ...body, color: colors.muted, letterSpacing: 4, textTransform: 'uppercase', fontSize: 13 },
  stack: { gap: 12 },
  links: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, marginTop: 4 },
  link: { ...body, color: colors.muted, fontSize: 16 },
  copy: { ...body, color: colors.muted, fontSize: 16, lineHeight: 24 },
  error: { ...body, color: colors.hunter, fontSize: 15 },
})
