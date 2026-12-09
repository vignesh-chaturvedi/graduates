import React from 'react'
import { requestWidgetUpdate, type WidgetTaskHandlerProps } from 'react-native-android-widget'

import { ClassStatusWidget } from './class-status-widget'
import { lastWidgetData, loadWidgetData } from './widget-data'

export const WIDGET_NAMES = ['ClassStatus', 'ClassStatusSmall'] as const

/** Runs headless: when a widget is added, resized, or due its 30-minute update. Taps open deep links. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const compact = props.widgetInfo.widgetName === 'ClassStatusSmall'
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED':
      props.renderWidget(<ClassStatusWidget data={await loadWidgetData()} compact={compact} />)
      break
    default:
      break
  }
}

let pending: Promise<void> | null = null

/** Redraws every Graduates widget on the home screen with fresh data. Cheap when there are none. */
export function refreshWidgets(): Promise<void> {
  if (pending) return pending
  pending = (async () => {
    try {
      const data = (await loadWidgetData()) ?? lastWidgetData()
      for (const name of WIDGET_NAMES) {
        requestWidgetUpdate({
          widgetName: name,
          renderWidget: () => <ClassStatusWidget data={data} compact={name === 'ClassStatusSmall'} />,
        })
      }
    } finally {
      pending = null
    }
  })()
  return pending
}
