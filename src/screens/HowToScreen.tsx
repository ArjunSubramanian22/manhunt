import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'
import { NavButton, Screen } from '@/components/ui'
import { SAFETY_RULES } from '@/content/rules'
import { useViewport } from '@/hooks/useViewport'
import { body, colors, display, hairline, mono } from '@/theme'

const chapters = [
  {
    id: 'hunters',
    index: '01',
    title: 'Hunters',
    color: colors.hunter,
    figure: 'hunter' as const,
    body: 'After the head start you see every active runner and every fellow hunter. Tag by hand. The runner has to confirm. GPS only checks that the tag is close enough to ask.',
  },
  {
    id: 'runners',
    index: '02',
    title: 'Runners',
    color: colors.runner,
    figure: 'runner' as const,
    body: 'You see other runners. You never see hunter coordinates, markers, directions, or trails. Use the head start. Stay human until the timer ends.',
  },
  {
    id: 'proximity',
    index: '03',
    title: 'Proximity',
    color: colors.hunter,
    figure: 'bands' as const,
    body: 'Safe is over 80 meters. Nearby is within 80. Danger is within 50. Critical is within 25. The warning has no direction. A stale or offline fix is labeled.',
  },
  {
    id: 'tags',
    index: '04',
    title: 'Infection',
    color: colors.hunter,
    figure: 'tag' as const,
    body: 'Confirm only if they actually touched you. A confirmed tag turns you into a hunter immediately, opens runner locations on your map, and turns your interface red. A dispute goes to the host or a referee. GPS never tags anyone by itself.',
  },
  {
    id: 'bounds',
    index: '05',
    title: 'Winning',
    color: colors.primary,
    figure: 'boundary' as const,
    body: 'Hunters win the moment zero runners remain. Runners win if the timer expires with at least one runner still human. The orange circle is the field. Leaving it starts a grace timer. It does not eliminate you.',
  },
]

export function HowToScreen() {
  const router = useRouter()
  const { wide } = useViewport()
  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, wide && styles.wide]}>
        <NavButton label="Back" onPress={() => router.back()} />
        <Text style={[mono, styles.kicker]}>FIELD MANUAL</Text>
        <Text style={[display, styles.title]}>How to play</Text>
        <Text style={styles.body}>
          One mode. A physical tag, confirmed by the runner, infects them. Hunters then see the remaining runners. The match does not stop.
        </Text>
        <View style={wide ? styles.grid : styles.stack}>
          {chapters.map((chapter) => (
            <View key={chapter.id} style={[styles.chapter, wide && styles.chapterWide]}>
              <Figure kind={chapter.figure} color={chapter.color} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[mono, { color: chapter.color, fontSize: 12, letterSpacing: 1 }]}>{chapter.index}</Text>
                <Text style={[display, styles.chapterTitle]}>{chapter.title}</Text>
                <Text style={styles.body}>{chapter.body}</Text>
              </View>
            </View>
          ))}
        </View>
        <Text style={[display, styles.section]}>Safety</Text>
        {SAFETY_RULES.map((rule, index) => (
          <View key={rule} style={styles.rule}>
            <Text style={[mono, styles.ruleIndex]}>{String(index + 1).padStart(2, '0')}</Text>
            <Text style={styles.body}>{rule}</Text>
          </View>
        ))}
      </ScrollView>
    </Screen>
  )
}

function Figure({ kind, color }: { kind: (typeof chapters)[number]['figure']; color: string }) {
  return (
    <Svg width={72} height={72} viewBox="0 0 72 72">
      <Rect x="1" y="1" width="70" height="70" stroke={colors.line} fill={colors.surface} />
      {kind === 'hunter' ? (
        <>
          <Circle cx="36" cy="36" r="16" stroke={color} strokeWidth="1.5" fill="none" />
          <Line x1="36" y1="14" x2="36" y2="58" stroke={color} strokeWidth="1.5" />
          <Line x1="14" y1="36" x2="58" y2="36" stroke={color} strokeWidth="1.5" />
        </>
      ) : null}
      {kind === 'runner' ? <Path d="M14 50 C24 18 40 58 58 22" stroke={color} strokeWidth="2" fill="none" /> : null}
      {kind === 'bands' ? (
        <>
          <Circle cx="36" cy="36" r="8" stroke={colors.hunter} strokeWidth="2" fill="none" />
          <Circle cx="36" cy="36" r="16" stroke={colors.jail} strokeWidth="1.5" fill="none" />
          <Circle cx="36" cy="36" r="24" stroke={colors.muted} strokeWidth="1.5" fill="none" />
        </>
      ) : null}
      {kind === 'tag' ? (
        <>
          <Circle cx="24" cy="40" r="6" fill={colors.hunter} />
          <Circle cx="48" cy="28" r="6" fill={colors.runner} />
          <Line x1="29" y1="37" x2="43" y2="31" stroke={colors.text} strokeWidth="1.5" />
        </>
      ) : null}
      {kind === 'boundary' ? <Circle cx="36" cy="36" r="20" stroke={colors.primary} strokeWidth="2" fill="none" /> : null}
    </Svg>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: 40, gap: 14, width: '100%', maxWidth: 980, alignSelf: 'center' },
  wide: { paddingTop: 8 },
  kicker: { color: colors.primary, letterSpacing: 2, fontSize: 12 },
  title: { fontSize: 48, lineHeight: 50, marginTop: -6 },
  modes: { gap: 8 },
  modesWide: { flexDirection: 'row' },
  mode: { flex: 1, borderWidth: hairline, borderColor: colors.line, padding: 14, gap: 6, backgroundColor: colors.surface },
  modeTitle: { fontSize: 26, color: colors.primary },
  stack: { gap: 16, marginTop: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 8 },
  chapter: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  chapterWide: { width: '48%' },
  chapterTitle: { fontSize: 24 },
  body: { ...body, color: colors.text, fontSize: 15, lineHeight: 22, flex: 1 },
  section: { fontSize: 28, marginTop: 10 },
  rule: { flexDirection: 'row', gap: 12, borderTopWidth: hairline, borderColor: colors.line, paddingTop: 10 },
  ruleIndex: { color: colors.primary, fontSize: 12, width: 24, marginTop: 3 },
})
