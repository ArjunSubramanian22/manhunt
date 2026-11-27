import { StyleSheet, View } from 'react-native'
import { Compass, Locate, Minus, Plus } from 'lucide-react-native'
import { colors } from '@/theme'
import { IconButton } from './ui'

const ink = '#202124'

export function MapChrome({
  anchor,
  inset,
  bearing,
  onZoomIn,
  onZoomOut,
  onNorth,
  onRecenter,
}: {
  anchor: 'top' | 'bottom'
  inset: number
  bearing: number
  onZoomIn: () => void
  onZoomOut: () => void
  onNorth: () => void
  onRecenter?: () => void
}) {
  const edge = anchor === 'top' ? { top: inset } : { bottom: inset }
  return (
    <View pointerEvents="box-none" style={[styles.stack, edge]}>
      <IconButton label="Reset north" tone="paper" onPress={onNorth}>
        <View style={{ transform: [{ rotate: `${-bearing}deg` }] }}>
          <Compass color={ink} size={18} strokeWidth={2.3} />
        </View>
      </IconButton>
      <IconButton label="Zoom in" tone="paper" onPress={onZoomIn}>
        <Plus color={ink} size={18} strokeWidth={2.3} />
      </IconButton>
      <IconButton label="Zoom out" tone="paper" onPress={onZoomOut}>
        <Minus color={ink} size={18} strokeWidth={2.3} />
      </IconButton>
      {onRecenter ? (
        <IconButton label="Recenter map" tone="paper" onPress={onRecenter}>
          <Locate color={colors.mapYou} size={18} strokeWidth={2.3} />
        </IconButton>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { position: 'absolute', right: 10, gap: 8, zIndex: 2 },
})
