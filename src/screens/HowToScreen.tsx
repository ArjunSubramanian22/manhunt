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
    body: 'Tag by hand. The runner has to confirm. GPS only checks that a tag is plausible. In Classic, a confirmed tag sends them to jail. In Infection, they become a hunter.',
  },
  {
    id: 'runners',
    index: '02',
    title: 'Runners',
    color: colors.runner,
    figure: 'runner' as const,
    body: 'Use the head start. Stay inside the boundary. You win if you are still free when time runs out. Hunters never see your live position.',
  },
  {
    id: 'pings',
    index: '03',
    title: 'Approximate pings',
    color: colors.runner,
    figure: 'ping' as const,
    body: 'On each ping, every hunter sees the same circle. It is an uncertainty area, not a live dot. The label shows how old the ping is. Stale pings are dashed.',
  },
  {
    id: 'proximity',
    index: '04',
    title: 'Proximity',
    color: colors.jail,
    figure: 'bands' as const,
    body: 'Runners only get a band. Safe is outside 80 meters. Near is inside 80. Warning is inside 50. Danger is inside 25. The game does not give a direction.',
  },
  {
    id: 'tags',
    index: '05',
    title: 'Tagging',
    color: colors.hunter,
    figure: 'tag' as const,
    body: 'A hunter requests a tag when GPS can corroborate the distance. Confirm only if they actually touched you. A dispute goes to the host or a referee.',
  },
  {
    id: 'jail',
    index: '06',
    title: 'Jailbreaks',
    color: colors.jail,
    figure: 'jail' as const,
    body: 'Classic only. A free runner stands inside the yellow jail and holds Jailbreak to release jailed runners. Infection has no jail.',
  },
  {
    id: 'bounds',
    index: '07',
    title: 'Boundaries',
    color: colors.primary,
    figure: 'boundary' as const,
    body: 'The orange circle is the field. The yellow marker is jail. Leaving the field starts a grace timer. It does not eliminate you by itself.',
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
        <View style={[styles.modes, wide && styles.modesWide]}>
          <View style={styles.mode}>
            <Text style={[display, styles.modeTitle]}>Classic</Text>
            <Text style={styles.body}>Runners get a head start. Tags send them to jail. Hunters win if every runner is jailed. Runners win if one is still free at the end.</Text>
          </View>
          <View style={styles.mode}>
            <Text style={[display, styles.modeTitle, { color: colors.runner }]}>Infection</Text>
            <Text style={styles.body}>A tagged runner becomes a hunter immediately. There is no jail. Hunters win if everyone is infected.</Text>
          </View>
        </View>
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
        <Text style={[display, styles.section]}>Optional power-ups</Text>
        <Text style={styles.body}>
          Power-ups are off unless the host turns them on. Decoy replaces your next ping with a false circle. Ghost skips that ping. Recon shows still hunter circles, at least 60 meters wide, for 15 seconds. Expose forces one extra approximate runner ping. None of them show an exact position or a direction.
        </Text>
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
      {kind === 'ping' ? <Circle cx="36" cy="36" r="18" stroke={color} strokeWidth="2" strokeDasharray="4 3" fill="none" /> : null}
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
      {kind === 'jail' ? <Rect x="22" y="18" width="28" height="36" stroke={color} strokeWidth="2" fill="none" /> : null}
      {kind === 'boundary' ? (
        <>
          <Circle cx="34" cy="36" r="20" stroke={colors.primary} strokeWidth="2" fill="none" />
          <Rect x="44" y="42" width="8" height="8" fill={colors.jail} />
        </>
      ) : null}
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
