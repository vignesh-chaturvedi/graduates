import { Stack } from 'expo-router/stack'

import { colors, fonts } from '@/theme/brand'

export default function ClassLayout() {
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.ink },
        headerStyle: { backgroundColor: colors.ink },
        headerTintColor: colors.royalLight,
        headerTitleStyle: { fontFamily: fonts.bodySemiBold, color: colors.paper },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false, title: 'Class' }} />
      <Stack.Screen name="practice" options={{ title: 'Practice' }} />
      <Stack.Screen name="[id]" options={{ title: 'Class results' }} />
    </Stack>
  )
}
