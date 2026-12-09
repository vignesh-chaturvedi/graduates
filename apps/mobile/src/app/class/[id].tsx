import { Redirect, useLocalSearchParams } from 'expo-router'

import { ResultsScreen } from '@/features/game/results-screen'

/** graduates://class/{id}; graduates://class/current goes to the open class. */
export default function ClassByIdRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  if (id === 'current' || !/^\d+$/.test(id ?? '')) return <Redirect href="/class" />
  return <ResultsScreen id={Number(id)} />
}
