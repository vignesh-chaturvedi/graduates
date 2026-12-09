import React from 'react'
import { FlexWidget, TextWidget } from 'react-native-android-widget'

// Placeholder home-screen widget. Phase 4 fills it with the open class, multiplier and streak.
export function ClassStatusWidget({ compact }: { compact: boolean }) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'graduates://' }}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        justifyContent: 'center',
        backgroundColor: '#0d0f10',
        borderRadius: 16,
        padding: 12,
      }}
    >
      <TextWidget text="Graduates" style={{ fontSize: 16, color: '#ffffff' }} />
      <TextWidget
        text={compact ? 'Tap to play' : 'Open the app to see your class'}
        style={{ fontSize: 13, color: '#a7b1b9', marginTop: 4 }}
      />
    </FlexWidget>
  )
}
