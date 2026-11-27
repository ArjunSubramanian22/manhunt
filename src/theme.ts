import { Platform, type TextStyle, type ViewStyle } from 'react-native'

export const colors = {
  bg: '#090B0E',
  surface: '#171B22',
  surfaceRaised: '#1F252E',
  line: '#2A3340',
  lineStrong: '#3C4856',
  primary: '#FF5C35',
  hunter: '#FF365F',
  runner: '#27D9E7',
  jail: '#FFC400',
  success: '#28D99A',
  text: '#F5F7FA',
  muted: '#93A0AE',
  danger: '#FF365F',
  scrim: 'rgba(9, 11, 14, 0.82)',
  ink: '#090B0E',
  mapYou: '#1A73E8',
  mapBoundary: '#FF5C35',
  mapReveal: '#27D9E7',
  mapJail: '#FFC400',
  mapPaper: '#E8EEF2',
  mapInk: '#202124',
}

export const space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const

export const radius = {
  xs: 2,
  sm: 6,
  md: 10,
  lg: 14,
} as const

export const hairline = 1

export const elevation: Record<'overlay' | 'map', ViewStyle> = {
  overlay: {
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  map: {
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
}

export const motion = {
  press: 120,
  fade: 220,
  reveal: 1800,
} as const

const families = {
  display: Platform.select({
    web: 'BarlowCondensed, "Arial Narrow", Impact, sans-serif',
    default: 'BarlowCondensed',
  }),
  displayMedium: Platform.select({
    web: 'BarlowCondensedMedium, "Arial Narrow", sans-serif',
    default: 'BarlowCondensedMedium',
  }),
  body: Platform.select({
    web: 'IBMPlexSans, system-ui, sans-serif',
    default: 'IBMPlexSans',
  }),
  bodyMedium: Platform.select({
    web: 'IBMPlexSansMedium, system-ui, sans-serif',
    default: 'IBMPlexSansMedium',
  }),
  mono: Platform.select({
    web: 'IBMPlexMono, ui-monospace, "SF Mono", Menlo, monospace',
    default: 'IBMPlexMono',
  }),
}

export const display: TextStyle = {
  fontFamily: families.display,
  color: colors.text,
  fontWeight: 'normal',
}

export const displayMedium: TextStyle = {
  fontFamily: families.displayMedium,
  color: colors.text,
  fontWeight: 'normal',
}

export const body: TextStyle = {
  fontFamily: families.body,
  color: colors.text,
  fontWeight: 'normal',
}

export const bodyMedium: TextStyle = {
  fontFamily: families.bodyMedium,
  color: colors.text,
  fontWeight: 'normal',
}

export const mono: TextStyle = {
  fontFamily: families.mono,
  color: colors.text,
  fontWeight: 'normal',
  fontVariant: ['tabular-nums'],
}

export function roleColor(role: 'hunter' | 'runner' | 'referee' | string) {
  if (role === 'hunter') return colors.hunter
  if (role === 'runner') return colors.runner
  return colors.primary
}

export const avatarColor: Record<string, string> = {
  wolf: '#FF5C35',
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
