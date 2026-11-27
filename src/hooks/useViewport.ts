import { useWindowDimensions } from 'react-native'

export function useViewport() {
  const { width, height } = useWindowDimensions()
  return {
    width,
    height,
    phone: width < 768,
    wide: width >= 960,
  }
}
