import { Redirect, useLocalSearchParams } from 'expo-router'

/** graduates://reveal/{id} opens that class's results; anything else opens the class tab. */
export default function RevealRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={/^\d+$/.test(id ?? '') ? `/class/${id}` : '/class'} />
}
