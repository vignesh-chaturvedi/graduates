// Mounted once under the providers: creates the Android channels, keeps this device's registration
// current, opens the screen a tapped push points at (also when the tap launched the app), and
// refreshes class data when a push arrives while the app is open.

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

function openFrom(notification: Notifications.Notification) {
  const url = notification.request.content.data?.url
  Notifications.clearLastNotificationResponse()
  if (typeof url === 'string' && ALLOWED.test(url)) router.push(url as Href, { withAnchor: true })
}

export function usePushObserver() {
  const qc = useQueryClient()
  useEffect(() => {
    ensureChannels().catch(() => undefined)
    syncPushRegistration().catch(() => undefined)
    const launchedBy = Notifications.getLastNotificationResponse()
    if (launchedBy?.notification) openFrom(launchedBy.notification)
    const tapped = Notifications.addNotificationResponseReceivedListener((r) => openFrom(r.notification))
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
