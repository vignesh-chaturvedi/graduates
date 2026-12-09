import '../global.css'

import { Fraunces_600SemiBold, useFonts } from '@expo-google-fonts/fraunces'
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter'
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { Uniwind } from 'uniwind'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { colors, fonts } from '@/theme/brand'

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
      <AppTabs />
    </AppProviders>
  )
}

const hidden = { href: null } as const

function AppTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.ink },
        tabBarActiveTintColor: colors.royalLight,
        tabBarInactiveTintColor: colors.mutedDark,
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontFamily: fonts.bodyMedium },
        tabBarStyle: { backgroundColor: colors.ink, borderTopColor: colors.lineDark },
      }}
    >
      <Tabs.Screen
        name="class"
        options={{
          title: 'Class',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'school' : 'school-outline'} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="boards"
        options={{
          title: 'Boards',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'trophy' : 'trophy-outline'} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="me"
        options={{
          title: 'Me',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'person-circle' : 'person-circle-outline'} size={size} />
          ),
        }}
      />
      <Tabs.Screen name="index" options={hidden} />
      <Tabs.Screen name="reveal/[id]" options={hidden} />
      <Tabs.Screen name="wallet" options={hidden} />
      <Tabs.Screen name="tools" options={hidden} />
      <Tabs.Screen name="settings" options={hidden} />
    </Tabs>
  )
}
