// Asked after a lock, the moment a player has a reason to want results: turn on pushes or not now.

import { useState } from 'react'

import { errorText, useSession } from '@/features/api/api'
import { Body, Button, ErrorBox, Label, Muted, Panel, Strong } from '@/features/game/ui/type'
import { useEnablePush, usePermission, usePushSettings } from '@/features/push/data-access'
import { dismissPrompt, promptDismissed } from '@/features/push/push'

export function PushPrompt() {
  const session = useSession()
  const settings = usePushSettings()
  const perm = usePermission()
  const enable = useEnablePush()
  const [hidden, setHidden] = useState(promptDismissed)

  if (enable.isSuccess) {
    return (
      <Panel>
        <Strong>Notifications are on</Strong>
        <Muted>One push when each class opens, with how your last class went. Change it in Me, Notifications.</Muted>
      </Panel>
    )
  }
  if (!session || hidden || !settings.data || settings.data.enabled || !perm.data) return null
  if (!perm.data.granted && !perm.data.canAskAgain) return null
  return (
    <Panel>
      <Label>Results by push</Label>
      <Body>Get a push when each class opens, with how your last class went. Quiet hours are 23:00 to 08:00 your time.</Body>
      {enable.error ? <ErrorBox message={errorText(enable.error)} /> : null}
      <Button label="Turn on notifications" busy={enable.isPending} onPress={() => enable.mutate()} />
      <Button
        kind="ghost"
        label="Not now"
        onPress={() => {
          dismissPrompt()
          setHidden(true)
        }}
      />
    </Panel>
  )
}
