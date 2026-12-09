import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'

import { colors, fonts } from '@/theme/brand'

/** Class, Boards and Me. Everything else is a screen of the root stack above these tabs. */
export default function TabsLayout() {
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
    </Tabs>
  )
}
