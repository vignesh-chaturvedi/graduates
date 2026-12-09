import React from 'react'
import type { WidgetTaskHandlerProps } from 'react-native-android-widget'
import { ClassStatusWidget } from './class-status-widget'

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const compact = props.widgetInfo.widgetName === 'ClassStatusSmall'
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED':
      props.renderWidget(<ClassStatusWidget compact={compact} />)
      break
    default:
      break
  }
}
