import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Line, Rect } from 'react-native-svg'
import { colors, display } from '@/theme'

export function Wordmark({ size = 88, align = 'left' }: { size?: number; align?: 'left' | 'center' }) {
  const mark = Math.round(size * 0.34)
  return (
    <View style={[styles.row, align === 'center' && styles.center]}>
      <Mark size={mark} />
      <View>
        <Text
          accessibilityRole="header"
          style={[display, { fontSize: size, lineHeight: Math.round(size * 0.92), letterSpacing: size * 0.045, paddingRight: 2 }]}
        >
          HUNT
        </Text>
        <View style={[styles.rule, { width: Math.max(48, size * 0.46) }]} />
      </View>
    </View>
  )
}

function Mark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Rect x="1.5" y="1.5" width="45" height="45" stroke={colors.text} strokeWidth="1.5" fill="none" />
      <Circle cx="24" cy="24" r="13" stroke={colors.muted} strokeWidth="1.25" fill="none" />
      <Circle cx="24" cy="24" r="5" stroke={colors.primary} strokeWidth="1.75" fill="none" />
      <Line x1="24" y1="24" x2="38" y2="12" stroke={colors.primary} strokeWidth="2" />
      <Rect x="22" y="22" width="4" height="4" fill={colors.primary} />
    </Svg>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  center: { justifyContent: 'center' },
  rule: { height: 3, backgroundColor: colors.primary, marginTop: 4 },
})
