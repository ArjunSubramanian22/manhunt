import { Platform, StyleSheet, Text, TextInput, View } from 'react-native'
import { colors, hairline, mono, radius } from '@/theme'

export function CodeInput({
  value,
  onChange,
  autoFocus,
}: {
  value: string
  onChange: (value: string) => void
  autoFocus?: boolean
}) {
  const cells = Array.from({ length: 6 }, (_, index) => value[index] ?? '')
  return (
    <View style={styles.wrap}>
      <View pointerEvents="none" style={styles.cells}>
        {cells.map((char, index) => {
          const active = value.length === index
          return (
            <View key={index} style={[styles.cell, (char || active) && styles.cellLive, active && styles.cellActive]}>
              <Text style={[mono, styles.char]} maxFontSizeMultiplier={1.2}>
                {char}
              </Text>
            </View>
          )
        })}
      </View>
      <TextInput
        value={value}
        onChangeText={(text) => onChange(text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        maxLength={6}
        autoFocus={autoFocus}
        caretHidden
        keyboardType={Platform.OS === 'ios' ? 'ascii-capable' : 'visible-password'}
        accessibilityLabel="Room code"
        style={styles.input}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { minHeight: 64, justifyContent: 'center' },
  cells: { flexDirection: 'row', gap: 6 },
  cell: {
    flex: 1,
    height: 64,
    borderWidth: hairline,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellLive: { borderColor: colors.lineStrong },
  cellActive: { borderColor: colors.primary },
  char: { fontSize: 28, color: colors.text },
  input: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    color: 'transparent',
    fontSize: 28,
  },
})
