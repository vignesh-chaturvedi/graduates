// Keeps the home-screen widget current while the app is in use: on start and whenever the app comes
// back to the foreground. Locks, sign-in, sign-out and pushes refresh it where they happen.

import { useEffect } from 'react'
import { AppState } from 'react-native'

import { refreshWidgets } from './widget-task-handler'

export function useWidgetSync() {
  useEffect(() => {
    void refreshWidgets().catch(() => undefined)
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshWidgets().catch(() => undefined)
    })
    return () => sub.remove()
  }, [])
}
