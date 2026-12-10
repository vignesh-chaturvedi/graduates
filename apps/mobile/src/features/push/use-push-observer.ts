// Mounted once under the providers: creates the Android channels, keeps this device's registration
// current, opens the screen a tapped push points at while the app is running, and refreshes class
// data when a push arrives while the app is open. A tap that launches the app is handled by the
// start route (src/app/index.tsx), which redirects to the push's screen instead of the Class tab.

import { useQueryClient } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { router, type Href } from 'expo-router'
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

function openFrom(response: Notifications.NotificationResponse) {
  const target = pushTarget(response)
  Notifications.clearLastNotificationResponse()
  if (target) router.push(target, { withAnchor: true })
}

export function usePushObserver() {
  const qc = useQueryClient()
  useEffect(() => {
    ensureChannels().catch(() => undefined)
    syncPushRegistration().catch(() => undefined)
    const tapped = Notifications.addNotificationResponseReceivedListener(openFrom)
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
}
