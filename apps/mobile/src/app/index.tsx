import * as Notifications from 'expo-notifications'
import { Redirect, type Href } from 'expo-router'
import { useEffect, useState } from 'react'

import { claimResponse, pushTarget } from '@/features/push/use-push-observer'

type Launch = { target: Href; response: Notifications.NotificationResponse | null }

/**
 * The start route. When a tapped push launched the app, open the screen it points at; otherwise the
 * Class tab. Deciding here, rather than navigating after start-up, means the default redirect can
 * never land on top of the push's screen. A response that reaches JavaScript only after this route
 * has redirected is opened by the push observer instead (src/features/push/use-push-observer.ts).
 */
export default function Index() {
  const response = Notifications.useLastNotificationResponse()
  const [launch, setLaunch] = useState<Launch | null>(null)
  // Decide once, from the first known value. Acting on the response clears it, which flips the hook
  // to null; following that flip sent a push launch to the Class tab instead of its screen.
  if (launch === null && response !== undefined) {
    setLaunch({ target: pushTarget(response) ?? '/class', response })
  }
  useEffect(() => {
    if (!launch) return
    if (launch.response) claimResponse(launch.response, 'start route')
    else console.log('[graduates-push] start route: no launch response')
  }, [launch])
  if (!launch) return null
  return <Redirect href={launch.target} withAnchor={launch.target !== '/class'} />
}
