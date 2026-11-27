import { type ReactNode } from 'react'
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { body, colors, display } from '@/theme'
import { tapFeedback } from '@/lib/audio'

export function Screen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets()
  return <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }, style]}>{children}</View>
}

export function Button({
  label,
  onPress,
  tone = 'primary',
  disabled,
  icon,
}: {
  label: string
  onPress: () => void
  tone?: 'primary' | 'hunter' | 'runner' | 'ghost' | 'jail'
  disabled?: boolean
  icon?: ReactNode
}) {
  const background =
    tone === 'ghost' ? 'transparent' : tone === 'hunter' ? colors.hunter : tone === 'runner' ? colors.runner : tone === 'jail' ? colors.jail : colors.primary
  const color = tone === 'ghost' ? colors.text : tone === 'runner' || tone === 'jail' ? '#090D12' : '#090D12'
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        void tapFeedback()
        onPress()
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.82 : 1, borderColor: tone === 'ghost' ? colors.line : background },
      ]}
    >
      {icon}
      <Text style={[display, styles.buttonLabel, { color }]}>{label}</Text>
    </Pressable>
  )
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  autoCapitalize = 'words',
}: {
  label: string
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  autoCapitalize?: 'none' | 'words' | 'characters'
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.kicker}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        style={[body, styles.input]}
      />
    </View>
  )
}

export function Stepper({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  format?: (value: number) => string
}) {
  return (
    <View style={styles.stepper}>
      <View style={{ flex: 1 }}>
        <Text style={styles.kicker}>{label}</Text>
        <Text style={[display, styles.stepValue]}>{format ? format(value) : String(value)}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={() => onChange(Math.max(min, value - step))} style={styles.stepButton}>
        <Text style={[display, styles.stepGlyph]}>−</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => onChange(Math.min(max, value + step))} style={styles.stepButton}>
        <Text style={[display, styles.stepGlyph]}>+</Text>
      </Pressable>
    </View>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable key={option.value} accessibilityRole="button" onPress={() => onChange(option.value)} style={[styles.segment, selected && styles.segmentOn]}>
            <Text style={[display, styles.segmentLabel, selected && { color: '#090D12' }]}>{option.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Banner({ text, tone = 'danger' }: { text: string; tone?: 'danger' | 'warn' | 'info' }) {
  const background = tone === 'warn' ? colors.jail : tone === 'info' ? colors.surfaceRaised : colors.hunter
  const color = tone === 'info' ? colors.text : '#090D12'
  return (
    <View style={[styles.banner, { backgroundColor: background }]}>
      <Text style={[body, { color, fontSize: 16, fontWeight: '700' }]}>{text}</Text>
    </View>
  )
}

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <Text style={[display, styles.sheetTitle]}>{title}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
            <Text style={[display, { color: colors.muted, fontSize: 18 }]}>Close</Text>
          </Pressable>
        </View>
        {children}
      </View>
    </Modal>
  )
}

export function Spinner() {
  return <ActivityIndicator color={colors.primary} size="large" />
}

export function Avatar({ id, label, size = 42 }: { id: string; label: string; size?: number }) {
  const palette = ['#FF6534', '#27D9E7', '#FFC400', '#28D99A', '#FF365F', '#F5F7FA']
  const color = palette[Math.abs(hash(id)) % palette.length] ?? colors.primary
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}>
      <Text style={[display, { color: '#090D12', fontSize: size * 0.38 }]}>{label.slice(0, 1).toUpperCase()}</Text>
    </View>
  )
}

function hash(value: string) {
  return value.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0)
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  button: {
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 18,
  },
  buttonLabel: { fontSize: 18, letterSpacing: 1.2, textTransform: 'uppercase' },
  field: { gap: 8 },
  kicker: { ...body, color: colors.muted, fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase' },
  input: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    fontSize: 20,
    color: colors.text,
  },
  stepper: {
    minHeight: 72,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepValue: { fontSize: 22, marginTop: 2 },
  stepButton: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: { fontSize: 28, color: colors.text },
  segmented: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 16, padding: 4, gap: 4 },
  segment: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: colors.primary },
  segmentLabel: { color: colors.text, fontSize: 14, letterSpacing: 0.6 },
  banner: { borderRadius: 14, padding: 14 },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    gap: 12,
    maxHeight: '80%',
  },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetTitle: { fontSize: 28 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
})
