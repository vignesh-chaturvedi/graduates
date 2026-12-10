import * as Notifications from 'expo-notifications'
import { Redirect } from 'expo-router'
import { useEffect } from 'react'

import { pushTarget } from '@/features/push/use-push-observer'

/**
 * The start route. When a tapped push launched the app, open the screen it points at; otherwise the
 * Class tab. Deciding here, rather than navigating after start-up, means the default redirect can
 * never land on top of the push's screen. A response that reaches JavaScript only after this route
 * has redirected is opened by the push observer's listener instead.
 */
export default function Index() {
  const response = Notifications.useLastNotificationResponse()
  const target = pushTarget(response)
  useEffect(() => {
    if (target) Notifications.clearLastNotificationResponse()
  }, [target])
  if (response === undefined) return null
  return target ? <Redirect href={target} withAnchor /> : <Redirect href="/class" />
}
