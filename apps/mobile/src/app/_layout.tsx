import '../global.css'

import { Fraunces_600SemiBold, useFonts } from '@expo-google-fonts/fraunces'
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter'
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono'
import { Stack } from 'expo-router/stack'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { Uniwind } from 'uniwind'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { usePushObserver } from '@/features/push/use-push-observer'
import { useWidgetSync } from '@/widget/use-widget-sync'
import { colors } from '@/theme/brand'

SplashScreen.preventAutoHideAsync().catch(() => undefined)
// The game is designed on Ink; the template's own screens follow it in dark mode.
Uniwind.setTheme('dark')

export default function Layout() {
  const [loaded, error] = useFonts({
    Fraunces_600SemiBold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    JetBrainsMono_500Medium,
  })
  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => undefined)
  }, [loaded, error])
  if (!loaded && !error) return null
  return (
    <AppProviders>
      <RootStack />
    </AppProviders>
  )
}

/** Deep links into settings or a reveal open above the tabs, so going back returns to them. */
export const unstable_settings = { initialRouteName: '(tabs)' }

/**
 * The tabs sit at the bottom of a stack. A hidden tab cannot be navigated to at all in this version
 * of expo-router, so every route that is not a tab is a screen of this stack instead.
 */
function RootStack() {
  usePushObserver()
  useWidgetSync()
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ink } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="index" />
      <Stack.Screen name="reveal/[id]" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="wallet" />
      <Stack.Screen name="tools" />
    </Stack>
  )
}

