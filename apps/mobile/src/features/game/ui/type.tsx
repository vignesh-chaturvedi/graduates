// Brand text and small building blocks. Colors and fonts come from src/theme/brand.ts.

import type { PropsWithChildren } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, View, type TextProps, type ViewStyle } from 'react-native'

import { colors, fonts } from '@/theme/brand'

type T = PropsWithChildren<TextProps & { color?: string; size?: number; center?: boolean }>

const base = (p: T, family: string, size: number, color: string) => [
  {
    fontFamily: family,
    fontSize: p.size ?? size,
    color: p.color ?? color,
    textAlign: p.center ? ('center' as const) : undefined,
  },
  p.style,
]

// Headings stop growing at 1.3 times their size, so very large system fonts cannot push them out of
// their cards; body text follows the system setting in full.
export const Display = (p: T) => (
  <Text maxFontSizeMultiplier={1.3} {...p} style={base(p, fonts.display, 30, colors.paper)} />
)
export const Title = (p: T) => (
  <Text maxFontSizeMultiplier={1.3} {...p} style={base(p, fonts.display, 22, colors.paper)} />
)
export const Body = (p: T) => <Text {...p} style={base(p, fonts.body, 15, colors.paper)} />
export const Strong = (p: T) => <Text {...p} style={base(p, fonts.bodySemiBold, 15, colors.paper)} />
export const Muted = (p: T) => <Text {...p} style={base(p, fonts.body, 13, colors.mutedDark)} />
export const Mono = (p: T) => <Text {...p} style={base(p, fonts.mono, 15, colors.paper)} />
export const Label = (p: T) => (
  <Text
    {...p}
    style={[...base(p, fonts.bodySemiBold, 11, colors.mutedDark), { letterSpacing: 0.8, textTransform: 'uppercase' }]}
  />
)

export function Pill({ text, color, filled }: { text: string; color: string; filled?: boolean }) {
  return (
    <View
      style={{
        borderColor: color,
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 3,
        backgroundColor: filled ? color : 'transparent',
      }}
    >
      <Text
        maxFontSizeMultiplier={1.5}
        style={{ fontFamily: fonts.bodySemiBold, fontSize: 12, color: filled ? colors.ink : color }}
      >
        {text}
      </Text>
    </View>
  )
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  busy,
  disabled,
  style,
  accessibilityHint,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'survive' | 'rug' | 'ghost'
  busy?: boolean
  disabled?: boolean
  style?: ViewStyle
  accessibilityHint?: string
}) {
  const bg = {
    primary: colors.royal,
    secondary: colors.surfaceDark,
    survive: colors.survive,
    rug: colors.rug,
    ghost: 'transparent',
  }[kind]
  const fg = kind === 'survive' || kind === 'rug' ? colors.ink : colors.paper
  const off = disabled || busy
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        {
          backgroundColor: bg,
          borderRadius: 14,
          paddingVertical: 14,
          paddingHorizontal: 18,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: off ? 0.5 : pressed ? 0.85 : 1,
          borderWidth: kind === 'secondary' || kind === 'ghost' ? 1 : 0,
          borderColor: colors.lineDark,
          minHeight: 50,
        },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 16, color: fg }}>{label}</Text>
      )}
    </Pressable>
  )
}

export function Panel({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  return (
    <View
      style={[
        {
          backgroundColor: colors.surfaceDark,
          borderColor: colors.lineDark,
          borderWidth: 1,
          borderRadius: 20,
          padding: 16,
          gap: 10,
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export const COINGECKO_API_URL = 'https://www.coingecko.com/en/api/'

/** Required beside every data surface: "Powered by Coingecko API", linked, and the GeckoTerminal source. */
export function Attribution({ compact }: { compact?: boolean }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Powered by Coingecko API. Source: GeckoTerminal"
      onPress={() => Linking.openURL(COINGECKO_API_URL)}
      hitSlop={8}
      style={{ alignItems: compact ? 'flex-start' : 'center' }}
    >
      <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.mutedDark }}>
        <Text style={{ textDecorationLine: 'underline', color: colors.royalLight }}>Powered by Coingecko API</Text>
        {'  ·  Source: GeckoTerminal'}
      </Text>
    </Pressable>
  )
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <ActivityIndicator color={colors.royalLight} size="large" />
    </View>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Panel style={{ borderColor: colors.rug }}>
      <Body>{message}</Body>
      {onRetry ? <Button kind="secondary" label="Try again" onPress={onRetry} /> : null}
    </Panel>
  )
}
