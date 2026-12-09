// Brand tokens. See brand.md at the repository root for usage and contrast notes.

export const colors = {
  ink: '#0B0D17',
  paper: '#F7F7F2',
  surfaceDark: '#151A2E',
  surfaceLight: '#FFFFFF',
  lineDark: '#262C44',
  lineLight: '#E4E6EE',
  royal: '#3557FF',
  royalLight: '#5B78FF',
  royalDeep: '#1F37C4',
  gold: '#FFC83D',
  survive: '#19C37D',
  rug: '#FF4D4F',
  mutedDark: '#9AA3B8',
  mutedLight: '#5B6275',
} as const

/** Font family names as registered by @expo-google-fonts. */
export const fonts = {
  display: 'Fraunces_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemiBold: 'Inter_600SemiBold',
  mono: 'JetBrainsMono_500Medium',
} as const

export const fontSize = {
  display: 34,
  title: 24,
  body: 16,
  label: 14,
  caption: 12,
} as const
