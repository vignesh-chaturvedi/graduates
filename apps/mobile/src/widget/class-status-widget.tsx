import React from 'react'
import { FlexWidget, TextWidget } from 'react-native-android-widget'

import type { WidgetData } from './widget-data'

// Brand colors as plain hex: widgets render outside React Native, so they cannot read the theme.
const INK = '#0B0D17'
const PAPER = '#F7F7F2'
const MUTED = '#9AA3B8'
const ROYAL_LIGHT = '#5B78FF'
const GOLD = '#FFC83D'
const SURVIVE = '#19C37D'

const OPEN_CLASS = { clickAction: 'OPEN_URI', clickActionData: { uri: 'graduates://class/current' } } as const
const OPEN_SOURCES = { clickAction: 'OPEN_URI', clickActionData: { uri: 'graduates://me/sources' } } as const

const streakText = (d: WidgetData): string =>
  d.streakDays && d.streakDays > 0 ? `${d.streakDays}-day streak` : d.signedIn ? 'No streak yet' : ''

/**
 * 4x2: class, status, multiplier or lock time, last result, streak and the data line. 2x2: class,
 * status and streak. A tap opens the open class; the data line opens Data sources.
 */
export function ClassStatusWidget({ data, compact }: { data: WidgetData | null; compact: boolean }) {
  // The widget library calls this as a plain function to build the widget tree, outside React's
  // renderer, so the React Compiler's memoization hook must not be added to it.
  'use no memo'
  if (!data) {
    return (
      <FlexWidget
        {...OPEN_CLASS}
        accessibilityLabel="Graduates. Open the app to load your class."
        style={{ height: 'match_parent', width: 'match_parent', backgroundColor: INK, borderRadius: 22, padding: 14, justifyContent: 'center' }}
      >
        <TextWidget text="GRADUATES" style={{ fontSize: 11, color: MUTED, letterSpacing: 0.08, fontWeight: '600' }} />
        <TextWidget text="Open the app to load your class" style={{ fontSize: 14, color: PAPER, marginTop: 6 }} maxLines={2} />
      </FlexWidget>
    )
  }
  const label = [data.title, data.status, data.detail, compact ? null : data.lastResult, streakText(data)].filter(Boolean).join('. ')

  if (compact) {
    return (
      <FlexWidget
        {...OPEN_CLASS}
        accessibilityLabel={`Graduates. ${label}`}
        style={{ height: 'match_parent', width: 'match_parent', backgroundColor: INK, borderRadius: 22, padding: 12, justifyContent: 'space-between' }}
      >
        <TextWidget text="GRADUATES" style={{ fontSize: 10, color: MUTED, letterSpacing: 0.08, fontWeight: '600' }} />
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text={data.title} style={{ fontSize: 16, color: PAPER, fontWeight: '700' }} maxLines={2} truncate="END" />
          <TextWidget
            text={data.status}
            style={{ fontSize: 12, color: data.locked ? SURVIVE : ROYAL_LIGHT, marginTop: 2 }}
            maxLines={2}
            truncate="END"
          />
        </FlexWidget>
        <TextWidget text={streakText(data)} style={{ fontSize: 12, color: GOLD, fontWeight: '600' }} maxLines={1} />
      </FlexWidget>
    )
  }

  return (
    <FlexWidget
      {...OPEN_CLASS}
      accessibilityLabel={`Graduates. ${label}`}
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: INK, borderRadius: 22, padding: 14, justifyContent: 'space-between' }}
    >
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', width: 'match_parent' }}>
        <TextWidget text="GRADUATES" style={{ fontSize: 11, color: MUTED, letterSpacing: 0.08, fontWeight: '600' }} />
        <TextWidget text={streakText(data)} style={{ fontSize: 12, color: GOLD, fontWeight: '600' }} maxLines={1} />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'column', width: 'match_parent' }}>
        <TextWidget text={data.title} style={{ fontSize: 18, color: PAPER, fontWeight: '700' }} maxLines={1} truncate="END" />
        <TextWidget
          text={data.status}
          style={{ fontSize: 14, color: data.locked ? SURVIVE : ROYAL_LIGHT, marginTop: 2 }}
          maxLines={1}
          truncate="END"
        />
        {data.detail ? (
          <TextWidget text={data.detail} style={{ fontSize: 12, color: MUTED, marginTop: 2 }} maxLines={1} truncate="END" />
        ) : null}
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', width: 'match_parent' }}>
        <TextWidget
          text={data.lastResult ? `Last: ${data.lastResult}` : ''}
          style={{ fontSize: 12, color: PAPER }}
          maxLines={1}
          truncate="END"
        />
        <TextWidget
          {...OPEN_SOURCES}
          accessibilityLabel="Data from Coingecko API. Opens Data sources."
          text="Data: Coingecko API"
          style={{ fontSize: 10, color: MUTED }}
        />
      </FlexWidget>
    </FlexWidget>
  )
}
