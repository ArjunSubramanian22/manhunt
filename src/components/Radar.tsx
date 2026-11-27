import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { colors } from '@/theme'

export function Radar({ size = 280 }: { size?: number }) {
  const spin = useSharedValue(0)
  useEffect(() => {
    spin.value = withRepeat(withTiming(360, { duration: 4200, easing: Easing.linear }), -1)
  }, [spin])
  const sweep = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }))
  const ring = size / 2
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {[0.95, 0.68, 0.42].map((scale) => (
        <View
          key={scale}
          style={{
            position: 'absolute',
            width: size * scale,
            height: size * scale,
            borderRadius: ring,
            borderWidth: 1,
            borderColor: 'rgba(39,217,231,0.35)',
          }}
        />
      ))}
      <View style={[styles.cross, { width: size, height: 1 }]} />
      <View style={[styles.cross, { width: 1, height: size }]} />
      <Animated.View style={[styles.sweep, { width: ring, height: ring, borderTopRightRadius: ring }, sweep]} />
      <View style={styles.core} />
    </View>
  )
}

const styles = StyleSheet.create({
  cross: { position: 'absolute', backgroundColor: 'rgba(245,247,250,0.08)' },
  sweep: {
    position: 'absolute',
    backgroundColor: 'rgba(255,101,52,0.28)',
    top: '0%',
    left: '50%',
  },
  core: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.primary,
  },
})
