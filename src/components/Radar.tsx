import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Line } from 'react-native-svg'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { colors } from '@/theme'

export function Radar({ size = 280 }: { size?: number }) {
  const reduced = usePrefersReducedMotion()
  const spin = useSharedValue(reduced ? 32 : 0)
  useEffect(() => {
    if (reduced) {
      cancelAnimation(spin)
      spin.value = 32
      return
    }
    spin.value = withRepeat(withTiming(360, { duration: 7200, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(spin)
  }, [reduced, spin])
  const sweep = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }))
  const ring = size / 2
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      <Svg width={size} height={size}>
        {[0.9, 0.64, 0.38].map((scale) => (
          <Circle
            key={scale}
            cx={ring}
            cy={ring}
            r={(size * scale) / 2}
            stroke="rgba(147,160,174,0.45)"
            strokeWidth={1}
            fill="none"
          />
        ))}
        <Line x1={ring} y1={10} x2={ring} y2={size - 10} stroke="rgba(245,247,250,0.14)" strokeWidth={1} />
        <Line x1={10} y1={ring} x2={size - 10} y2={ring} stroke="rgba(245,247,250,0.14)" strokeWidth={1} />
      </Svg>
      <Animated.View pointerEvents="none" style={[styles.sweep, { width: size, height: size }, sweep]}>
        <View
          style={{
            position: 'absolute',
            left: ring,
            top: 0,
            width: ring,
            height: ring,
            backgroundColor: 'rgba(255,92,53,0.2)',
            borderTopRightRadius: ring,
          }}
        />
      </Animated.View>
      <View style={[styles.blip, { top: size * 0.28, left: size * 0.67, backgroundColor: colors.runner }]} />
      <View style={[styles.blip, { top: size * 0.6, left: size * 0.3, backgroundColor: colors.hunter }]} />
      <View style={[styles.core, { left: ring - 4, top: ring - 4 }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  sweep: { position: 'absolute', left: 0, top: 0 },
  blip: { position: 'absolute', width: 7, height: 7, borderRadius: 1 },
  core: { position: 'absolute', width: 8, height: 8, borderRadius: 2, backgroundColor: colors.primary },
})
