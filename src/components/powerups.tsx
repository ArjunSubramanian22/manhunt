import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { Crosshair, Ghost, Radar, Shield } from 'lucide-react-native'
import { Sheet } from '@/components/ui'
import type { PowerUpKind } from '@/domain'
import { POWERUP_META } from '@/lib/modifiers'
import { body, bodyMedium, colors, display, hairline, mono, radius } from '@/theme'

const ICONS = {
  decoy: Ghost,
  recon: Radar,
  expose: Crosshair,
  ghost: Shield,
} as const

export function PowerUpIcon({ kind, size = 18 }: { kind: PowerUpKind; size?: number }) {
  const Icon = ICONS[kind]
  return <Icon color={colors.ink} size={size} strokeWidth={2.3} />
}

export function PowerUpMarker({ kind, label }: { kind: PowerUpKind; label?: string }) {
  const meta = POWERUP_META[kind]
  return (
    <View style={[styles.marker, { backgroundColor: meta.color }]} accessibilityLabel={label ?? meta.label}>
      <PowerUpIcon kind={kind} size={14} />
      <Text style={[display, styles.markerText]}>{meta.label}</Text>
    </View>
  )
}

export function PowerUpInventory({
  kind,
  usesSpent,
  usesMax,
  pending,
  onActivate,
}: {
  kind: PowerUpKind | null
  usesSpent: number
  usesMax: number
  pending?: boolean
  onActivate: () => void
}) {
  if (!kind) {
    return (
      <View style={styles.empty} accessibilityLabel="Power-up slot empty">
        <Text style={[mono, styles.emptyText]}>SLOT EMPTY · {usesSpent}/{usesMax} USED</Text>
      </View>
    )
  }
  const meta = POWERUP_META[kind]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Activate ${meta.label}. ${meta.detail}`}
      onPress={onActivate}
      disabled={pending}
      style={[styles.held, { borderColor: meta.color }]}
    >
      <View style={[styles.badge, { backgroundColor: meta.color }]}>
        <PowerUpIcon kind={kind} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[display, { fontSize: 18, color: meta.color }]}>{pending ? 'CONFIRMING' : meta.label}</Text>
        <Text style={styles.detail} numberOfLines={2}>
          {meta.detail}
        </Text>
      </View>
    </Pressable>
  )
}

export function PowerUpRules() {
  return (
    <View style={{ gap: 8 }}>
      {(Object.keys(POWERUP_META) as PowerUpKind[]).map((kind) => (
        <View key={kind} style={styles.rule}>
          <PowerUpMarker kind={kind} />
          <Text style={styles.detail}>{POWERUP_META[kind].detail}</Text>
        </View>
      ))}
      <Text style={styles.detail}>
        Pickups appear only at points the host marked as public and safe. You collect inside a radius, not on an exact coordinate. Recon is a single snapshot, not live hunter tracking.
      </Text>
    </View>
  )
}

export function PowerUpPickupToast({ text }: { text: string }) {
  return (
    <View accessibilityRole="alert" style={styles.toast}>
      <Text style={[bodyMedium, { color: colors.text }]}>{text}</Text>
    </View>
  )
}

export function PowerUpActivationSheet({
  visible,
  kind,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  visible: boolean
  kind: PowerUpKind | null
  pending: boolean
  error: string | null
  onClose: () => void
  onConfirm: () => void
}) {
  const meta = kind ? POWERUP_META[kind] : null
  return (
    <Sheet visible={visible} title={meta ? meta.label : 'Power-up'} onClose={onClose}>
      <Text style={styles.detail}>{meta?.detail}</Text>
      {error ? <Text style={[bodyMedium, { color: colors.hunter }]}>{error}</Text> : null}
      <Pressable accessibilityRole="button" disabled={pending || !kind} onPress={onConfirm} style={[styles.confirm, meta ? { backgroundColor: meta.color } : null]}>
        <Text style={[display, { color: colors.ink, fontSize: 18 }]}>{pending ? 'CONFIRMING' : 'ACTIVATE'}</Text>
      </Pressable>
    </Sheet>
  )
}

export async function powerupFeedback(success: boolean) {
  if (Platform.OS === 'web') return
  await Haptics.notificationAsync(
    success ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
  ).catch(() => undefined)
}

export function PowerUpEffectIndicator({ text }: { text: string }) {
  return (
    <View accessibilityRole="alert" style={styles.effect}>
      <Text style={[bodyMedium, { color: colors.ink }]}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  marker: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4 },
  markerText: { color: colors.ink, fontSize: 13, letterSpacing: 0.6 },
  empty: { minHeight: 44, borderWidth: hairline, borderColor: colors.line, justifyContent: 'center', paddingHorizontal: 12 },
  emptyText: { color: colors.muted, fontSize: 12, letterSpacing: 1 },
  held: { minHeight: 64, borderWidth: 2, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 },
  badge: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  detail: { ...body, color: colors.muted, fontSize: 13, lineHeight: 18, flex: 1 },
  rule: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  effect: { backgroundColor: '#27D9E7', paddingHorizontal: 14, paddingVertical: 10 },
  toast: { backgroundColor: colors.surface, borderWidth: hairline, borderColor: colors.line, padding: 12 },
  confirm: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
})
