import QRCode from 'qrcode'
import { View } from 'react-native'
import { colors } from '@/theme'

export function QRCodeView({ value, size = 180 }: { value: string; size?: number }) {
  const code = QRCode.create(value, { errorCorrectionLevel: 'M' })
  const count = code.modules.size
  const cell = size / count
  const cells: { key: string; x: number; y: number }[] = []
  for (let y = 0; y < count; y += 1) {
    for (let x = 0; x < count; x += 1) {
      if (code.modules.get(x, y)) cells.push({ key: `${x}-${y}`, x, y })
    }
  }
  return (
    <View style={{ width: size, height: size, backgroundColor: colors.text, padding: 8, borderRadius: 12 }}>
      <View style={{ flex: 1 }}>
        {cells.map((item) => (
          <View
            key={item.key}
            style={{
              position: 'absolute',
              left: item.x * cell,
              top: item.y * cell,
              width: cell,
              height: cell,
              backgroundColor: colors.bg,
            }}
          />
        ))}
      </View>
    </View>
  )
}
