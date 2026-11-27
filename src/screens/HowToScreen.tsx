import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Button, Screen } from '@/components/ui'
import { HOW_TO_PLAY, SAFETY_RULES } from '@/content/rules'
import { body, colors, display } from '@/theme'

export function HowToScreen() {
  const router = useRouter()
  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[display, styles.title]}>How to play</Text>
        {HOW_TO_PLAY.map((item) => (
          <View key={item.title} style={styles.block}>
            <Text style={[display, styles.heading]}>{item.title}</Text>
            <Text style={styles.body}>{item.body}</Text>
          </View>
        ))}
        <Text style={[display, styles.heading]}>Safety</Text>
        {SAFETY_RULES.map((rule) => (
          <Text key={rule} style={styles.body}>
            {rule}
          </Text>
        ))}
        <Button label="Back" tone="ghost" onPress={() => router.back()} />
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  content: { padding: 22, gap: 14, paddingBottom: 40 },
  title: { fontSize: 48 },
  heading: { fontSize: 28, color: colors.primary },
  block: { gap: 6 },
  body: { ...body, color: colors.text, fontSize: 17, lineHeight: 25 },
})
