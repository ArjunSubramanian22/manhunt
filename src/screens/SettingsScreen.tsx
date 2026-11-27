import { Pressable, StyleSheet, Switch, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Button, Field, Screen } from '@/components/ui'
import { AVATARS } from '@/domain'
import { usePreferences } from '@/store/preferences'
import { body, colors, display } from '@/theme'

export function SettingsScreen() {
  const router = useRouter()
  const prefs = usePreferences()
  return (
    <Screen style={styles.screen}>
      <Text style={[display, styles.title]}>Settings</Text>
      <Field label="Nickname" value={prefs.nickname} onChangeText={(nickname) => void prefs.update({ nickname })} placeholder="Your call sign" />
      <Text style={styles.kicker}>Avatar</Text>
      <View style={styles.avatars}>
        {AVATARS.map((avatar) => (
          <Pressable key={avatar} onPress={() => void prefs.update({ avatar })} style={[styles.chip, prefs.avatar === avatar && styles.chipOn]}>
            <Text style={[display, { color: prefs.avatar === avatar ? '#090D12' : colors.text }]}>{avatar}</Text>
          </Pressable>
        ))}
      </View>
      <Row label="Alert sound" value={prefs.sound} onChange={(sound) => void prefs.update({ sound })} />
      <Row label="Haptics" value={prefs.haptics} onChange={(haptics) => void prefs.update({ haptics })} />
      <Text style={styles.note}>
        HUNT signs you in anonymously. There is no password. Precise location is kept only for the current game and deleted within 24 hours. Browser vibration and background GPS are not guaranteed, especially on iPhone Safari.
      </Text>
      <Button label="Back" tone="ghost" onPress={() => router.back()} />
    </Screen>
  )
}

function Row({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.row}>
      <Text style={[body, { fontSize: 18 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.line }} />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { padding: 22, gap: 16 },
  title: { fontSize: 48 },
  kicker: { ...body, color: colors.muted, letterSpacing: 1.4, textTransform: 'uppercase', fontSize: 12 },
  avatars: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primary },
  row: {
    minHeight: 58,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  note: { ...body, color: colors.muted, lineHeight: 22 },
})
