// Push settings on the server, and turning push on and off from this device.

import type { PushChannel, PushSettings } from '@graduates/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { $session, api, useSession } from '@/features/api/api'
import {
  askPermission,
  deviceOffsetMin,
  deviceTimeZone,
  ensureChannels,
  lastRegistered,
  permission,
  pushToken,
  rememberRegistered,
} from '@/features/push/push'

export const pushKeys = {
  all: ['push'] as const,
  settings: (wallet: string | null) => ['push', 'settings', wallet] as const,
  permission: ['push', 'permission'] as const,
}

export function usePushSettings() {
  const session = useSession()
  return useQuery({
    queryKey: pushKeys.settings(session?.wallet ?? null),
    queryFn: api.push,
    enabled: Boolean(session),
  })
}

export function usePermission() {
  return useQuery({ queryKey: pushKeys.permission, queryFn: permission })
}

/** The permission was refused; `blocked` when Android will no longer ask. */
export class PushNotAllowed extends Error {
  constructor(readonly blocked: boolean) {
    super(
      blocked
        ? 'Notifications are blocked for Graduates. Turn them on in Android settings.'
        : 'Notifications were not allowed.',
    )
  }
}

async function register(): Promise<PushSettings> {
  const session = $session.get()
  if (!session) throw new Error('Sign in on the Me tab first.')
  const p = await askPermission()
  if (!p.granted) throw new PushNotAllowed(!p.canAskAgain)
  const token = await pushToken()
  const timeZone = deviceTimeZone()
  const offset = deviceOffsetMin()
  const settings = await api.pushRegister({ token, timeZone, tzOffsetMin: offset })
  rememberRegistered({ wallet: session.wallet, token, timeZone: timeZone ?? null, offset })
  return settings
}

/** Asks for the permission, then registers this device's push token for the signed-in wallet. */
export function useEnablePush() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: register,
    onSuccess: (settings) => qc.setQueryData(pushKeys.settings($session.get()?.wallet ?? null), settings),
    onSettled: () => qc.invalidateQueries({ queryKey: pushKeys.permission }),
  })
}

export function useDisablePush() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const settings = await api.pushOff()
      rememberRegistered(null)
      return settings
    },
    onSuccess: (settings) => qc.setQueryData(pushKeys.settings($session.get()?.wallet ?? null), settings),
  })
}

export function useUpdatePush() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { channels?: PushChannel[]; quietFrom?: number; quietTo?: number }) =>
      api.pushSettings({ ...body, timeZone: deviceTimeZone(), tzOffsetMin: deviceOffsetMin() }),
    onSuccess: (settings) => qc.setQueryData(pushKeys.settings($session.get()?.wallet ?? null), settings),
  })
}

export function useTestPush() {
  return useMutation({ mutationFn: api.pushTest })
}

/**
 * On start, for a wallet that turned push on from this device: register again when the token, time
 * zone or UTC offset changed, so quiet hours follow the player and a rotated token keeps working.
 */
export async function syncPushRegistration(): Promise<void> {
  const session = $session.get()
  const last = lastRegistered()
  if (!session || !last || last.wallet !== session.wallet) return
  if (!(await permission()).granted) return
  await ensureChannels()
  const token = await pushToken()
  const timeZone = deviceTimeZone() ?? null
  const offset = deviceOffsetMin()
  if (last.token === token && last.timeZone === timeZone && last.offset === offset) return
  await api.pushRegister({ token, timeZone: timeZone ?? undefined, tzOffsetMin: offset })
  rememberRegistered({ wallet: session.wallet, token, timeZone, offset })
}

/** Signing out stops this device's pushes for that wallet. Best effort: sign-out never waits on it. */
export async function forgetPushOnSignOut(): Promise<void> {
  const last = lastRegistered()
  rememberRegistered(null)
  if (last && last.wallet === $session.get()?.wallet) await api.pushOff().catch(() => undefined)
}
