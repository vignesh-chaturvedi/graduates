import { Stack } from 'expo-router/stack'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle } from '@/features/shell/ui/shell-ui-page-header'

/** Opened straight at Notifications (from Me or a deep link), the stack still has Settings beneath it. */
export const unstable_settings = { initialRouteName: 'index' }

export default function SettingsLayout() {
  const { foregroundColor, navigationHeaderOptions, tintColor } = useTheme()

  return (
    <Stack
      screenOptions={{
        gestureEnabled: true,
        ...navigationHeaderOptions,
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="settings-outline"
              tintColor={tintColor}
              title="Settings"
            />
          ),
          title: 'Settings',
        }}
      />
      <Stack.Screen
        name="notifications"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="notifications-outline"
              tintColor={tintColor}
              title="Notifications"
            />
          ),
          title: 'Notifications',
        }}
      />
      <Stack.Screen name="widget" options={{ title: 'Previews' }} />
      <Stack.Screen
        name="cluster"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="server-outline"
              tintColor={tintColor}
              title="Cluster"
            />
          ),
          title: 'Cluster',
        }}
      />
    </Stack>
  )
}
