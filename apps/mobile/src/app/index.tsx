import * as Notifications from 'expo-notifications'
import { Redirect } from 'expo-router'
import { useEffect } from 'react'

import { claimResponse, pushTarget } from '@/features/push/use-push-observer'

/**
 * The start route. When a tapped push launched the app, open the screen it points at; otherwise the
 * Class tab. Deciding here, rather than navigating after start-up, means the default redirect can
 * never land on top of the push's screen. A response that reaches JavaScript only after this route
 * has redirected is opened by the push observer instead (src/features/push/use-push-observer.ts).
 */
export default function Index() {
  const response = Notifications.useLastNotificationResponse()
  const target = pushTarget(response)
  useEffect(() => {
    if (response) claimResponse(response, 'start route')
    else if (response === null) console.log('[graduates-push] start route: no launch response')
  }, [response])
  if (response === undefined) return null
  return target ? <Redirect href={target} withAnchor /> : <Redirect href="/class" />
}
