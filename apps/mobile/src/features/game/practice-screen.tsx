// Practice: five tokens from the last 72 hours whose 24 hours are already up. Call each one and
// see straight away what happened, with the House's call beside yours. No points, no wallet needed.

import type { Call, PracticeCard } from '@graduates/shared'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { errorText } from '@/features/api/api'
import { usePractice } from '@/features/game/data-access'
import { callWord, OutcomeLine } from '@/features/game/ui/evidence-card'
import { PricePathChart } from '@/features/game/ui/price-path'
import { SwipeDeck } from '@/features/game/ui/swipe-deck'
import {
  Attribution,
  Body,
  Button,
  Display,
  ErrorBox,
  Label,
  Loading,
  Muted,
  Panel,
  Strong,
  Title,
} from '@/features/game/ui/type'
import { colors } from '@/theme/brand'

const outcomeColor = (o: string) => (o === 'S' ? colors.survive : o === 'R' ? colors.rug : colors.mutedDark)

export function PracticeScreen() {
  const q = usePractice()
  const router = useRouter()
  const [calls, setCalls] = useState<Call[]>([])
  const [showing, setShowing] = useState(false)

  if (q.isLoading) return <Loading />
  const cards = q.data?.cards ?? []

  const again = async () => {
    setCalls([])
    setShowing(false)
    await q.refetch()
  }

  if (q.error || cards.length === 0) {
    return (
      <Shell>
        <Display>Practice</Display>
        {q.error ? (
          <ErrorBox message={errorText(q.error)} onRetry={() => q.refetch()} />
        ) : (
          <Panel>
            <Title>Nothing to practice on yet</Title>
            <Body color={colors.mutedDark}>
              Practice uses tokens whose 24 hours are already up, so the first ones appear about a day after recording
              began. Check back soon.
            </Body>
          </Panel>
        )}
      </Shell>
    )
  }

  const index = calls.length
  const current = cards[showing ? index - 1 : index] as PracticeCard | undefined
  const finished = !showing && index >= cards.length

  if (finished) {
    const mine = cards.filter((c, i) => c.result.outcome !== 'V' && calls[i] === c.result.outcome).length
    const house = cards.filter((c) => c.result.outcome !== 'V' && c.house === c.result.outcome).length
    return (
      <Shell>
        <Label>Practice round</Label>
        <Display>
          You {mine} of {cards.length}, House {house}
        </Display>
        <Body color={colors.mutedDark}>
          {mine > house
            ? 'You beat the House.'
            : mine === house
              ? 'Level with the House.'
              : 'The House read these better.'}{' '}
          Real classes open at 01:00 and 13:00 UTC, with points and a streak.
        </Body>
        {cards.map((c, i) => (
          <Panel key={c.mint}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Strong>{c.symbol ?? 'Unnamed'}</Strong>
              <Muted>
                You {callWord(calls[i] as Call)} · House {callWord(c.house)}
              </Muted>
            </View>
            <OutcomeLine result={c.result} myCall={calls[i]} house={c.house} />
          </Panel>
        ))}
        <Button label="Another round" onPress={again} />
        <Button kind="secondary" label="Back to the class" onPress={() => router.back()} />
        <Attribution />
      </Shell>
    )
  }

  if (showing && current) {
    const mine = calls[index - 1] as Call
    return (
      <Shell>
        <Label>
          Card {index} of {cards.length}
        </Label>
        <Title>{current.symbol ?? 'Unnamed'}</Title>
        <Panel>
          <OutcomeLine result={current.result} myCall={mine} house={current.house} />
          {current.result.path ? (
            <PricePathChart path={current.result.path} color={outcomeColor(current.result.outcome)} />
          ) : null}
          <Muted>
            You called {callWord(mine)}. The House called {callWord(current.house)}.
          </Muted>
        </Panel>
        <Button label={index >= cards.length ? 'See the round' : 'Next card'} onPress={() => setShowing(false)} />
        <Attribution />
      </Shell>
    )
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <View style={{ flex: 1, padding: 16, gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Label>Practice</Label>
          <Muted>{"These tokens' 24 hours are already over. Swipe, then see what happened."}</Muted>
        </View>
        <SwipeDeck
          cards={cards}
          index={index}
          onCall={(c) => {
            setCalls((xs) => [...xs, c])
            setShowing(true)
          }}
        />
      </View>
    </SafeAreaView>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>{children}</ScrollView>
    </SafeAreaView>
  )
}
