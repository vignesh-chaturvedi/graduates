// Device side of push: Android channels, the permission, the Expo push token and the device's time
// zone. Channels are created at start, before any push can arrive, so every push lands in the
// channel the server names.

import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { colors } from '@/theme/brand'

export const CHANNELS = [
  {
    id: 'classes',
    name: 'Classes and results',
    description: 'When a class opens, with the results of the class that opened 24 hours earlier.',
    importance: AndroidImportance.HIGH,
  },
  {
    id: 'reminders',
    name: 'Lock reminders',
    description: 'Six hours after a class opens, if you have not locked it.',
    importance: AndroidImportance.DEFAULT,
  },
  {
    id: 'prizes',
    name: 'Prizes',
    description: 'Weekly Seeker league prizes.',
    importance: AndroidImportance.HIGH,
  },
  {
    id: 'general',
    name: 'General',
    description: 'Test pushes and notices about your account.',
    importance: AndroidImportance.DEFAULT,
  },
] as const

let configured = false

/** Shows pushes while the app is open, too. Safe to call more than once. */
export function configureNotifications() {
  if (configured) return
  configured = true
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  })
}

export async function ensureChannels(): Promise<void> {
  if (Platform.OS !== 'android') return
  await Promise.all(
    CHANNELS.map((c) =>
      Notifications.setNotificationChannelAsync(c.id, {
        name: c.name,
        description: c.description,
        importance: c.importance,
        lightColor: colors.royal,
        vibrationPattern: [0, 200, 120, 200],
      }),
    ),
  )
}

export type Permission = { granted: boolean; canAskAgain: boolean }

export async function permission(): Promise<Permission> {
  const p = await Notifications.getPermissionsAsync()
  return { granted: p.granted, canAskAgain: p.canAskAgain }
}

/** Asks once if Android still allows it. Channels must exist first, or Android 13 shows no prompt. */
export async function askPermission(): Promise<Permission> {
  await ensureChannels()
  const now = await permission()
  if (now.granted || !now.canAskAgain) return now
  const p = await Notifications.requestPermissionsAsync()
  return { granted: p.granted, canAskAgain: p.canAskAgain }
}

export async function pushToken(): Promise<string> {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined
  const projectId = extra?.eas?.projectId ?? Constants.easConfig?.projectId
  const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : {})
  return data
}

export function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

export const deviceOffsetMin = (): number => -new Date().getTimezoneOffset()

// What this device last told the server, so re-registering on start only happens when it changed.

const store = createMMKV({ id: 'graduates-push' })

export type Registered = { wallet: string; token: string; timeZone: string | null; offset: number }

export function lastRegistered(): Registered | null {
  try {
    const raw = store.getString('registered')
    return raw ? (JSON.parse(raw) as Registered) : null
  } catch {
    return null
  }
}

export function rememberRegistered(r: Registered | null) {
  if (r) store.set('registered', JSON.stringify(r))
  else store.remove('registered')
}

export const promptDismissed = (): boolean => store.getBoolean('prompt-dismissed') ?? false
export const dismissPrompt = () => store.set('prompt-dismissed', true)
