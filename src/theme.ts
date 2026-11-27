import { Platform, type TextStyle } from 'react-native'

export const colors = {
  bg: '#090D12',
  surface: '#141A21',
  surfaceRaised: '#1C242D',
  line: '#2A3540',
  primary: '#FF6534',
  runner: '#27D9E7',
  hunter: '#FF365F',
  jail: '#FFC400',
  success: '#28D99A',
  text: '#F5F7FA',
  muted: '#93A0AE',
  danger: '#FF365F',
  scrim: 'rgba(9, 13, 18, 0.72)',
}

export const display: TextStyle = {
  fontFamily: Platform.select({
    ios: 'AvenirNextCondensed-Bold',
    android: 'sans-serif-condensed',
    default: 'Impact, "Arial Narrow", sans-serif',
  }),
  color: colors.text,
}

export const body: TextStyle = {
  fontFamily: Platform.select({
    ios: 'System',
    android: 'sans-serif',
    default: 'system-ui, sans-serif',
  }),
  color: colors.text,
}

export function roleColor(role: 'hunter' | 'runner' | 'referee' | string) {
  if (role === 'hunter') return colors.hunter
  if (role === 'runner') return colors.runner
  return colors.primary
}

export const avatarColor: Record<string, string> = {
  wolf: '#FF6534',
  fox: '#FF8A3D',
  hawk: '#27D9E7',
  lynx: '#7C9CFF',
  bear: '#C08457',
  owl: '#F5F7FA',
  viper: '#28D99A',
  stag: '#FFC400',
  pike: '#5B8CFF',
  crow: '#C9D2DC',
  moth: '#D98CFF',
  bison: '#E7C27D',
}
