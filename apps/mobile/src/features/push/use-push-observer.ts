// Mounted once under the providers: creates the Android channels, keeps this device's registration
// current, opens the screen a tapped push points at, and refreshes class data when a push arrives
// while the app is open.
//
// A tapped push can reach JavaScript three ways, and each opens it at most once: the start route
// (src/app/index.tsx) when the tap launched the app; the response listener while the app runs; and
// a check once navigation is ready, for a launch response that arrived after the start route had
// already redirected. Each logs a "[graduates-push]" line, which release builds write to logcat.

import { useQueryClient } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { router, useRootNavigationState, type Href } from 'expo-router'
import { useEffect } from 'react'

import { syncPushRegistration } from '@/features/push/data-access'
import { configureNotifications, ensureChannels } from '@/features/push/push'
import { refreshWidgets } from '@/widget/widget-task-handler'

configureNotifications()

/** Only the game's own screens; a push can never open wallet tools or anything else. */
const ALLOWED = /^\/(class|reveal|boards|me|settings)(\/[A-Za-z0-9_-]+){0,2}$/

/** The screen a tapped push points at, or null for anything else. */
export function pushTarget(response: Notifications.NotificationResponse | null | undefined): Href | null {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null
  const url = response.notification.request.content.data?.url
  return typeof url === 'string' && ALLOWED.test(url) ? (url as Href) : null
}

const log = (...parts: unknown[]) => console.log('[graduates-push]', ...parts)

const describe = (r: Notifications.NotificationResponse | null | undefined) =>
  r === undefined
    ? 'undefined'
    : JSON.stringify({ id: r?.notification.request.identifier, action: r?.actionIdentifier, url: r?.notification.request.content.data?.url })

/** Notifications already acted on in this run, so no path opens one twice. */
const handled = new Set<string>()

/** Records that a response was dealt with: logs it, forgets it natively, and reports whether it was new. */
export function claimResponse(response: Notifications.NotificationResponse, via: string): boolean {
  const id = response.notification.request.identifier
  if (handled.has(id)) return false
  handled.add(id)
  log(via, describe(response), '->', pushTarget(response))
  Notifications.clearLastNotificationResponse()
  return true
}

function openFrom(response: Notifications.NotificationResponse, via: string) {
  if (!claimResponse(response, via)) return
  const target = pushTarget(response)
  if (target) router.push(target, { withAnchor: true })
}

export function usePushObserver() {
  const qc = useQueryClient()
  const navigationReady = Boolean(useRootNavigationState()?.key)

  useEffect(() => {
    ensureChannels().catch(() => undefined)
    syncPushRegistration().catch(() => undefined)
    const tapped = Notifications.addNotificationResponseReceivedListener((r) => openFrom(r, 'listener'))
    const received = Notifications.addNotificationReceivedListener(() => {
      void qc.invalidateQueries({ queryKey: ['class'] })
      void qc.invalidateQueries({ queryKey: ['me'] })
      void qc.invalidateQueries({ queryKey: ['boards'] })
      void refreshWidgets().catch(() => undefined)
    })
    return () => {
      tapped.remove()
      received.remove()
    }
  }, [qc])

  // A launch response that reached JavaScript only after the start route had redirected.
  useEffect(() => {
    if (!navigationReady) return
    const timer = setTimeout(() => {
      const late = Notifications.getLastNotificationResponse()
      log('ready check', describe(late))
      if (late) openFrom(late, 'ready check')
    }, 500)
    return () => clearTimeout(timer)
  }, [navigationReady])
}
