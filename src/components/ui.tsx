import { useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowLeft, Check, ChevronDown, ChevronUp } from 'lucide-react-native'
import { tapFeedback } from '@/lib/audio'
import { useViewport } from '@/hooks/useViewport'
import { avatarColor, body, bodyMedium, colors, display, elevation, hairline, mono, radius, space } from '@/theme'

type Tone = 'primary' | 'hunter' | 'runner' | 'ghost' | 'jail' | 'secondary'

function toneStyle(tone: Tone) {
  switch (tone) {
    case 'ghost':
      return { backgroundColor: 'transparent', borderColor: colors.lineStrong, color: colors.text }
    case 'secondary':
      return { backgroundColor: colors.surface, borderColor: colors.lineStrong, color: colors.text }
    case 'hunter':
      return { backgroundColor: colors.hunter, borderColor: colors.hunter, color: colors.ink }
    case 'runner':
      return { backgroundColor: colors.runner, borderColor: colors.runner, color: colors.ink }
    case 'jail':
      return { backgroundColor: colors.jail, borderColor: colors.jail, color: colors.ink }
    default:
      return { backgroundColor: colors.primary, borderColor: colors.primary, color: colors.ink }
  }
}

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
  size = 'md',
  style,
}: {
  label: string
  onPress: () => void
  tone?: Tone
  disabled?: boolean
  icon?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  style?: StyleProp<ViewStyle>
}) {
  const palette = toneStyle(tone)
  const minHeight = size === 'lg' ? 56 : size === 'sm' ? 44 : 48
  const fontSize = size === 'lg' ? 18 : size === 'sm' ? 13 : 16
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => {
        void tapFeedback()
        onPress()
      }}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight,
          backgroundColor: palette.backgroundColor,
          borderColor: palette.borderColor,
          opacity: disabled ? 0.42 : pressed ? 0.78 : 1,
        },
        Platform.OS === 'web' ? ({ cursor: disabled ? 'default' : 'pointer' } as ViewStyle) : null,
        style,
      ]}
    >
      {icon}
      <Text style={[display, styles.buttonLabel, { color: palette.color, fontSize }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </Pressable>
  )
}

export function IconButton({
  label,
  onPress,
  children,
  tone = 'surface',
}: {
  label: string
  onPress: () => void
  children: ReactNode
  tone?: 'surface' | 'paper' | 'ghost'
}) {
  const paper = tone === 'paper'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        void tapFeedback()
        onPress()
      }}
      style={({ pressed }) => [
        styles.iconButton,
        paper ? styles.iconPaper : tone === 'ghost' ? styles.iconGhost : styles.iconSurface,
        paper ? elevation.map : null,
        { opacity: pressed ? 0.72 : 1 },
        Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : null,
      ]}
    >
      {children}
    </Pressable>
  )
}

export function NavButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={styles.navButton}>
      <ArrowLeft color={colors.text} size={18} strokeWidth={2.4} />
      <Text style={[bodyMedium, { fontSize: 15 }]}>{label}</Text>
    </Pressable>
  )
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  autoCapitalize = 'words',
  hint,
  error,
  autoFocus,
  onSubmitEditing,
  returnKeyType,
}: {
  label: string
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  autoCapitalize?: TextInputProps['autoCapitalize']
  hint?: string
  error?: string | null
  autoFocus?: boolean
  onSubmitEditing?: () => void
  returnKeyType?: TextInputProps['returnKeyType']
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
        autoFocus={autoFocus}
        onSubmitEditing={onSubmitEditing}
        returnKeyType={returnKeyType}
        style={[body, styles.input, error ? styles.inputError : null]}
      />
      {error ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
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
        <Text style={[mono, styles.stepValue]}>{format ? format(value) : String(value)}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
        onPress={() => onChange(Math.max(min, value - step))}
        style={styles.stepButton}
      >
        <Text style={[display, styles.stepGlyph]}>−</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
        onPress={() => onChange(Math.min(max, value + step))}
        style={styles.stepButton}
      >
        <Text style={[display, styles.stepGlyph]}>+</Text>
      </Pressable>
    </View>
  )
}

export function Slider({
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
  const [width, setWidth] = useState(1)

  function apply(x: number) {
    const span = Math.max(step, max - min)
    const ratio = Math.min(1, Math.max(0, x / Math.max(1, width)))
    const snapped = Math.round((min + ratio * span) / step) * step
    onChange(Math.min(max, Math.max(min, snapped)))
  }

  const ratio = max === min ? 0 : (value - min) / (max - min)
  return (
    <View style={styles.sliderBlock}>
      <View style={styles.sliderHead}>
        <Text style={styles.kicker}>{label}</Text>
        <Text style={[mono, { fontSize: 16 }]}>{format ? format(value) : String(value)}</Text>
      </View>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') onChange(Math.min(max, value + step))
          if (event.nativeEvent.actionName === 'decrement') onChange(Math.max(min, value - step))
        }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => apply(event.nativeEvent.locationX)}
        onResponderMove={(event) => apply(event.nativeEvent.locationX)}
        style={styles.sliderHit}
      >
        <View style={styles.sliderTrack}>
          <View style={[styles.sliderFill, { width: `${Math.min(100, Math.max(0, ratio * 100))}%` }]} />
        </View>
        <View style={[styles.sliderThumb, { left: `${Math.min(100, Math.max(0, ratio * 100))}%` }]} />
      </View>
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
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, selected && styles.segmentOn]}
          >
            <Text style={[display, styles.segmentLabel, selected && { color: colors.ink }]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Banner({
  text,
  tone = 'danger',
  title,
}: {
  text: string
  tone?: 'danger' | 'warn' | 'info'
  title?: string
}) {
  const background = tone === 'warn' ? colors.jail : tone === 'info' ? colors.surfaceRaised : colors.hunter
  const color = tone === 'info' ? colors.text : colors.ink
  return (
    <View
      accessibilityRole={tone === 'info' ? 'text' : 'alert'}
      accessibilityLiveRegion={tone === 'danger' ? 'assertive' : 'polite'}
      style={[styles.banner, { backgroundColor: background }, tone === 'info' && styles.bannerInfo]}
    >
      {title ? <Text style={[display, { color, fontSize: 18, letterSpacing: 0.8 }]}>{title}</Text> : null}
      <Text style={[bodyMedium, { color, fontSize: 15, lineHeight: 21 }]}>{text}</Text>
    </View>
  )
}

export function Sheet({
  visible,
  title,
  onClose,
  children,
  dismissable = true,
}: {
  visible: boolean
  title: string
  onClose: () => void
  children: ReactNode
  dismissable?: boolean
}) {
  const insets = useSafeAreaInsets()
  const { wide } = useViewport()
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={dismissable ? onClose : () => undefined}>
      <View style={styles.modal}>
        <Pressable style={styles.scrim} onPress={dismissable ? onClose : undefined} accessibilityLabel={dismissable ? 'Close' : undefined} />
        <View style={[styles.sheet, wide && styles.sheetWide, { paddingBottom: Math.max(space.md, insets.bottom + space.sm) }]}>
          <View style={styles.sheetHead}>
            <Text style={[display, styles.sheetTitle]}>{title}</Text>
            {dismissable ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12} style={styles.closeHit}>
                <Text style={[bodyMedium, { color: colors.muted, fontSize: 15 }]}>Close</Text>
              </Pressable>
            ) : null}
          </View>
          {children}
        </View>
      </View>
    </Modal>
  )
}

export function Spinner() {
  return <ActivityIndicator color={colors.primary} size="large" />
}

export function Skeleton({ height = 14, width = '100%' as const }: { height?: number; width?: number | `${number}%` }) {
  return <View style={{ height, width, backgroundColor: colors.surfaceRaised, borderRadius: radius.sm }} />
}

export function Avatar({ id, label, size = 36 }: { id: string; label: string; size?: number }) {
  const palette = [colors.primary, colors.runner, colors.jail, colors.success, colors.hunter, colors.text]
  const color = avatarColor[id] ?? palette[Math.abs(hash(id)) % palette.length] ?? colors.primary
  return (
    <View style={[styles.avatar, { width: size, height: size, backgroundColor: color }]}>
      <Text style={[display, { color: colors.ink, fontSize: size * 0.42 }]}>{label.slice(0, 1).toUpperCase()}</Text>
    </View>
  )
}

export function SectionLabel({ index, title, hint }: { index?: string; title: string; hint?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.sectionRow}>
        {index ? <Text style={[mono, styles.sectionIndex]}>{index}</Text> : null}
        <Text style={[display, styles.sectionTitle]}>{title}</Text>
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  )
}

export function CheckRow({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={onPress} style={styles.check}>
      <View style={[styles.box, checked && styles.boxOn]}>{checked ? <Check color={colors.ink} size={16} strokeWidth={3} /> : null}</View>
      <Text style={[body, styles.checkLabel]}>{label}</Text>
    </Pressable>
  )
}

export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <View style={styles.disclosure}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={styles.disclosureHead}
      >
        <Text style={[bodyMedium, { fontSize: 16, flex: 1 }]}>{title}</Text>
        {open ? <ChevronUp color={colors.muted} size={18} /> : <ChevronDown color={colors.muted} size={18} />}
      </Pressable>
      {open ? <View style={{ gap: space.sm }}>{children}</View> : null}
    </View>
  )
}

export function StatusDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.status} accessibilityRole="text">
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[mono, { color, fontSize: 12, letterSpacing: 1.1 }]}>{label}</Text>
    </View>
  )
}

function hash(value: string) {
  return value.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0)
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  button: {
    borderRadius: radius.sm,
    borderWidth: hairline,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: space.xs,
    paddingHorizontal: space.md,
  },
  buttonLabel: { letterSpacing: 1.1, textTransform: 'uppercase' },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: hairline,
  },
  iconSurface: { backgroundColor: colors.surface, borderColor: colors.line },
  iconGhost: { backgroundColor: 'transparent', borderColor: colors.line },
  iconPaper: { backgroundColor: '#FFFFFF', borderColor: '#DADCE0' },
  navButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    alignSelf: 'flex-start',
    paddingRight: space.sm,
  },
  field: { gap: 6 },
  kicker: { ...bodyMedium, color: colors.muted, fontSize: 11, letterSpacing: 1.4, textTransform: 'uppercase' },
  input: {
    minHeight: 52,
    borderRadius: radius.sm,
    borderWidth: hairline,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    fontSize: 18,
    color: colors.text,
  },
  inputError: { borderColor: colors.hunter },
  hint: { ...body, color: colors.muted, fontSize: 13, lineHeight: 18 },
  errorText: { ...bodyMedium, color: colors.hunter, fontSize: 13, lineHeight: 18 },
  stepper: {
    minHeight: 64,
    borderRadius: radius.sm,
    borderWidth: hairline,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingLeft: 14,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepValue: { fontSize: 20, marginTop: 2 },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    borderWidth: hairline,
    borderColor: colors.line,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: { fontSize: 26, color: colors.text },
  sliderBlock: { gap: 8 },
  sliderHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  sliderHit: { height: 44, justifyContent: 'center' },
  sliderTrack: { height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: 'hidden' },
  sliderFill: { height: 4, backgroundColor: colors.primary },
  sliderThumb: {
    position: 'absolute',
    width: 22,
    height: 22,
    marginLeft: -11,
    borderRadius: 4,
    backgroundColor: colors.text,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: hairline,
    borderColor: colors.line,
    padding: 3,
    gap: 3,
  },
  segment: { flex: 1, minHeight: 44, borderRadius: radius.xs, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segmentOn: { backgroundColor: colors.primary },
  segmentLabel: { color: colors.text, fontSize: 14, letterSpacing: 0.6 },
  banner: { paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  bannerInfo: { borderWidth: hairline, borderColor: colors.line },
  modal: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.surface,
    borderTopWidth: hairline,
    borderColor: colors.line,
    paddingHorizontal: space.md,
    paddingTop: space.md,
    gap: space.sm,
    maxHeight: '86%',
  },
  sheetWide: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    borderWidth: hairline,
    borderBottomWidth: 0,
    marginBottom: space.lg,
  },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 },
  sheetTitle: { fontSize: 28, flex: 1 },
  closeHit: { minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  avatar: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionIndex: { color: colors.primary, fontSize: 12, letterSpacing: 1 },
  sectionTitle: { fontSize: 22, letterSpacing: 0.4 },
  check: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 },
  box: {
    width: 28,
    height: 28,
    borderRadius: radius.xs,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.primary },
  checkLabel: { flex: 1, fontSize: 15, lineHeight: 21 },
  disclosure: { borderTopWidth: hairline, borderBottomWidth: hairline, borderColor: colors.line, paddingVertical: 4, gap: 8 },
  disclosureHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
})
