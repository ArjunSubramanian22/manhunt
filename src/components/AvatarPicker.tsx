import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { AVATARS } from '@/domain'
import { bodyMedium, colors, radius } from '@/theme'
import { Avatar } from './ui'

export function AvatarPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { width } = useWindowDimensions()
  const columns = width >= 840 ? 6 : width >= 390 ? 4 : 3
  return (
    <View style={styles.grid}>
      {AVATARS.map((avatar) => {
        const selected = avatar === value
        return (
          <Pressable
            key={avatar}
            accessibilityRole="button"
            accessibilityLabel={`Avatar ${avatar}`}
            accessibilityState={{ selected }}
            onPress={() => onChange(avatar)}
            style={[styles.item, { width: `${100 / columns}%` }, selected && styles.selected]}
          >
            <Avatar id={avatar} label={avatar} size={40} />
            <Text style={[bodyMedium, styles.label, { color: selected ? colors.text : colors.muted }]} numberOfLines={1}>
              {avatar}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  item: { alignItems: 'center', gap: 6, paddingVertical: 8, minHeight: 76 },
  selected: { backgroundColor: colors.surface, borderRadius: radius.sm },
  label: { fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase' },
})
