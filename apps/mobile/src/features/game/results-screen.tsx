// Any class by number: the cards, your calls and, once settled, each outcome with its 24-hour path,
// your score and the House's.

import { explorerAccount, explorerTx, type Call, type ClassView, type MyLock } from '@graduates/shared'
import { Linking, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { errorText } from '@/features/api/api'
import { OpenClass, useNow } from '@/features/game/class-screen'
import { useClass } from '@/features/game/data-access'
import { localTime, ratioChange, utcTime } from '@/features/game/format'
import { ShareResult } from '@/features/game/share-card'
import { callWord, OutcomeLine } from '@/features/game/ui/evidence-card'
import { PricePathChart } from '@/features/game/ui/price-path'
import {
  Attribution,
  Body,
  Display,
  ErrorBox,
  Label,
  Loading,
  Mono,
  Muted,
  Panel,
  Pill,
  Strong,
} from '@/features/game/ui/type'
import { colors } from '@/theme/brand'

export function ResultsScreen({ id }: { id: number }) {
  const q = useClass(id)
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink, padding: 16 }}>
        <ErrorBox message={errorText(q.error ?? 'No such class yet.')} onRetry={() => q.refetch()} />
      </SafeAreaView>
    )
  }
  const cls = q.data
  if (cls.status === 'open') return <PlayableClass id={id} />
  const lock = cls.me?.lock ?? null
  const score = cls.me?.score ?? null
  const settled = cls.status === 'settled'
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 14 }}
        refreshControl={
          <RefreshControl
            refreshing={q.isRefetching}
            onRefresh={() => void q.refetch()}
            tintColor={colors.royalLight}
          />
        }
      >
        <Label>{settled ? 'Results' : cls.status === 'skipped' ? 'Skipped' : 'Waiting for results'}</Label>
        <Display>Class {cls.id}</Display>
        {settled ? (
          <Panel style={{ borderColor: colors.royal }}>
            {score ? (
              <>
                <Mono size={34} color={colors.gold}>
                  {score.points} points
                </Mono>
                <Body>
                  {score.correct} of 5 right; the House got {score.houseCorrect}.{' '}
                  {score.vsHouse > 0
                    ? 'You beat the House.'
                    : score.vsHouse < 0
                      ? 'The House did better.'
                      : 'Level with the House.'}
                </Body>
                <Muted>
                  x{(lock?.multiplier ?? 1).toFixed(2)} early-call multiplier, streak {score.streakDays} day
                  {score.streakDays === 1 ? '' : 's'}
                  {score.perfect ? ', 5 of 5 bonus' : ''}.
                </Muted>
              </>
            ) : (
              <Body>The House got {cls.houseCorrect ?? 0} of 5. You did not lock this class.</Body>
            )}
            <Muted>
              {cls.lockers} player{cls.lockers === 1 ? '' : 's'} locked.
            </Muted>
          </Panel>
        ) : cls.status !== 'skipped' ? (
          <Panel>
            <Body>
              Results at {localTime(cls.settlesAt)} your time ({utcTime(cls.settlesAt)}).
            </Body>
            {lock ? <Muted>You can share your result once the class settles.</Muted> : null}
          </Panel>
        ) : null}
        {settled && score && lock ? <ShareResult cls={cls} lock={lock} score={score} /> : null}

        {cls.cards.map((c, i) => {
          const mine = (lock?.calls[i] ?? null) as Call | null
          const r = c.result
          return (
            <Panel key={c.mint}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Strong numberOfLines={1} style={{ flex: 1 }}>
                  {i + 1}. {c.symbol ?? 'Unnamed'}
                </Strong>
                {mine ? (
                  <Pill text={`You ${callWord(mine)}`} color={mine === 'S' ? colors.survive : colors.rug} filled />
                ) : null}
                <Pill text={`House ${callWord(c.house)}`} color={colors.mutedDark} />
              </View>
              {r ? (
                <>
                  <OutcomeLine result={r} myCall={mine} house={c.house} />
                  {r.path ? (
                    <PricePathChart
                      path={r.path}
                      color={r.outcome === 'S' ? colors.survive : r.outcome === 'R' ? colors.rug : colors.mutedDark}
                    />
                  ) : null}
                  <Muted>
                    Low {ratioChange(r.minRatio)}, end {ratioChange(r.endRatio)}
                    {r.removedRatio !== null ? `, liquidity pulled ${Math.round(r.removedRatio * 100)}%` : ''}
                  </Muted>
                </>
              ) : null}
            </Panel>
          )
        })}

        <OnChainPanel cls={cls} lock={lock} />
        <Attribution />
      </ScrollView>
    </SafeAreaView>
  )
}

/** Links to what the class wrote on devnet, and to the player's own seal when there is one. */
function OnChainPanel({ cls, lock }: { cls: ClassView; lock: MyLock | null }) {
  const { classAccount, opened, settled, openSig, settleSig } = cls.chain
  const accountUrl = classAccount ? explorerAccount(classAccount) : null
  const slateUrl = openSig ? explorerTx(openSig) : opened ? accountUrl : null
  const outcomesUrl = settleSig ? explorerTx(settleSig) : settled ? accountUrl : null
  const sealedAt = lock?.sealedAt ?? null
  if (!slateUrl && !outcomesUrl && sealedAt === null) return null
  return (
    <Panel>
      <Label>On Solana (devnet)</Label>
      {slateUrl ? <ChainLink url={slateUrl} label="Slate committed when the class opened" /> : null}
      {outcomesUrl ? <ChainLink url={outcomesUrl} label="Outcomes written at settlement" /> : null}
      {sealedAt !== null ? (
        <ChainLink
          url={lock?.sealSig ? explorerTx(lock.sealSig) : null}
          label={`Your calls, sealed ${localTime(sealedAt)} your time`}
        />
      ) : null}
    </Panel>
  )
}

function ChainLink({ url, label }: { url: string | null; label: string }) {
  if (!url) return <Body>{label}</Body>
  return (
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(url)}>
      <Strong color={colors.royalLight}>{label}</Strong>
    </Pressable>
  )
}

/** A class still taking calls plays the same way from its own page as from the Class tab. */
function PlayableClass({ id }: { id: number }) {
  const q = useClass(id)
  const now = useNow()
  if (!q.data) return <Loading />
  return <OpenClass cls={q.data} now={now} refetch={() => void q.refetch()} refreshing={q.isRefetching} />
}
