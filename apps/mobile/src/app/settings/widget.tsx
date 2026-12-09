import type { ClassView, MyLock, MyScore } from '@graduates/shared'
import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { WidgetPreview } from 'react-native-android-widget'

import { ShareResult } from '@/features/game/share-card'
import { Body, Label } from '@/features/game/ui/type'
import { colors } from '@/theme/brand'
import { ClassStatusWidget } from '@/widget/class-status-widget'
import { loadWidgetData, type WidgetData } from '@/widget/widget-data'

// Sample data for the share card preview only: no class has settled yet when this was written.
const SAMPLE_CARDS: [string, 'S' | 'R' | 'V', boolean][] = [
  ['XDCNET', 'S', false],
  ['ACR', 'R', false],
  ['DOF', 'S', true],
  ['USPR', 'R', false],
  ['FOOD', 'V', false],
]
const SAMPLE_CLASS = {
  id: 4,
  opensAt: 1_797_037_200,
  cards: SAMPLE_CARDS.map(([symbol, outcome, moon], i) => ({ mint: `sample-${i}`, symbol, result: { outcome, moon } })),
} as unknown as ClassView
const SAMPLE_LOCK = { calls: ['S', 'R', 'S', 'S', 'R'] } as unknown as MyLock
const SAMPLE_SCORE: MyScore = { correct: 3, houseCorrect: 2, vsHouse: 1, perfect: false, streakDays: 2, points: 570 }
// Sample widget data, for the launcher's widget picker images (assets/widget-preview).
const SAMPLE_WIDGET: WidgetData = {
  title: 'Class 6',
  status: 'Make your calls',
  locked: false,
  detail: 'x1.5 until 13:30, locks 01:00',
  lastResult: 'Class 4: 4 of 5, +640',
  streakDays: 3,
  signedIn: true,
  updatedAt: 0,
}

/** Development builds only (linked from Settings when __DEV__): the widget with live data, and the share card with sample data. */
export default function PreviewsRoute() {
  const [data, setData] = useState<WidgetData | null>(null)
  useEffect(() => {
    void loadWidgetData().then(setData)
  }, [])
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.ink }} contentContainerStyle={{ padding: 16, gap: 14 }}>
      <Body color={colors.mutedDark}>The home-screen widget as it renders now, with live data from the API.</Body>
      <Label>Widget 4x2</Label>
      <WidgetPreview width={320} height={150} renderWidget={() => <ClassStatusWidget data={data} compact={false} />} />
      <Label>Widget 2x2</Label>
      <WidgetPreview width={150} height={150} renderWidget={() => <ClassStatusWidget data={data} compact />} />
      <Label>Widget 4x2 (sample data)</Label>
      <WidgetPreview width={320} height={150} renderWidget={() => <ClassStatusWidget data={SAMPLE_WIDGET} compact={false} />} />
      <Label>Widget 2x2 (sample data)</Label>
      <WidgetPreview width={150} height={150} renderWidget={() => <ClassStatusWidget data={SAMPLE_WIDGET} compact />} />
      <Label>Share card (sample data)</Label>
      <ShareResult cls={SAMPLE_CLASS} lock={SAMPLE_LOCK} score={SAMPLE_SCORE} />
    </ScrollView>
  )
}
