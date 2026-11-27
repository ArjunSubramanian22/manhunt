import { useId } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, Pattern, Path, Rect } from 'react-native-svg'

export function GridBackdrop() {
  const id = `hunt-grid-${useId().replace(/:/g, '')}`
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={id} width="56" height="56" patternUnits="userSpaceOnUse">
            <Path d="M 56 0 L 0 0 0 56" fill="none" stroke="rgba(245,247,250,0.045)" strokeWidth="1" />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  )
}
