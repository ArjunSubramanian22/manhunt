import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { AvatarPicker } from '@/components/AvatarPicker'
import { Field, NavButton, Screen } from '@/components/ui'
import { usePreferences } from '@/store/preferences'
import { useViewport } from '@/hooks/useViewport'
import { body, bodyMedium, colors, display, hairline } from '@/theme'

export function SettingsScreen() {
  const router = useRouter()
  const prefs = usePreferences()
  const { wide } = useViewport()
  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, wide && styles.wide]} keyboardShouldPersistTaps="handled">
        <NavButton label="Back" onPress={() => router.back()} />
        <Text style={[display, styles.title]}>Settings</Text>
        <Field label="Nickname" value={prefs.nickname} onChangeText={(nickname) => void prefs.update({ nickname })} placeholder="Your call sign" />
        <Text style={styles.kicker}>Avatar</Text>
        <AvatarPicker value={prefs.avatar || 'wolf'} onChange={(avatar) => void prefs.update({ avatar })} />
        <View style={styles.group}>
          <Row label="Alert sound" value={prefs.sound} onChange={(sound) => void prefs.update({ sound })} />
          <Row label="Haptics" value={prefs.haptics} onChange={(haptics) => void prefs.update({ haptics })} />
        </View>
        <Text style={styles.note}>
          HUNT signs you in anonymously. There is no password. During a hunt, hunters see live runner locations. Runners never see hunter coordinates. Location is kept only for the current game and deleted within 24 hours. Browser vibration and background GPS are not guaranteed, especially on iPhone Safari.
        </Text>
      </ScrollView>
    </Screen>
  )
}

function Row({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.row}>
      <Text style={[body, { fontSize: 16 }]}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.primary, false: colors.line }}
        thumbColor={colors.text}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: 36, gap: 16, width: '100%', maxWidth: 640, alignSelf: 'center' },
  wide: { paddingTop: 8 },
  title: { fontSize: 48, lineHeight: 50 },
  kicker: { ...bodyMedium, color: colors.muted, letterSpacing: 1.4, textTransform: 'uppercase', fontSize: 11 },
  group: { borderTopWidth: hairline, borderColor: colors.line },
  row: {
    minHeight: 56,
    borderBottomWidth: hairline,
    borderColor: colors.line,
    paddingHorizontal: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  note: { ...body, color: colors.muted, lineHeight: 22, fontSize: 15 },
})
