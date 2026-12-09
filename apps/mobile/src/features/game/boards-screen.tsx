// Boards: the global and Seeker leagues by week, by class and over Season 1, with the player's own
// row pinned when they rank below the top of the board.

import {
  SEASON_ONE_FIRST_CLASS,
  isPreseason,
  opensAt,
  settlesAt,
  type BoardPeriod,
  type BoardRow,
  type League,
  type LeaderboardResponse,
} from '@graduates/shared'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { errorText, useSession } from '@/features/api/api'
import { useNow } from '@/features/game/class-screen'
import { useLeaderboard } from '@/features/game/data-access'
import { localDateTime, shortAddress, utcDate } from '@/features/game/format'
import {
  Attribution,
  Body,
  Display,
  ErrorBox,
  Loading,
  Mono,
  Muted,
  Panel,
  Pill,
  Strong,
  Title,
} from '@/features/game/ui/type'
import { colors, fonts } from '@/theme/brand'

function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: K; label: string }[]
  value: K
  onChange: (k: K) => void
  label: string
}) {
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        backgroundColor: colors.surfaceDark,
        borderColor: colors.lineDark,
        borderWidth: 1,
        borderRadius: 14,
        padding: 4,
        gap: 4,
      }}
    >
      {options.map((o) => {
        const on = o.key === value
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            style={{
              flex: 1,
              alignItems: 'center',
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: on ? colors.royal : 'transparent',
            }}
          >
            <Strong size={14} color={on ? colors.paper : colors.mutedDark} style={{ fontFamily: fonts.bodySemiBold }}>
              {o.label}
            </Strong>
          </Pressable>
        )
      })}
    </View>
  )
}

function Arrow({ dir, target, onPress }: { dir: 'prev' | 'next'; target: number | null; onPress: (t: number) => void }) {
  const off = target === null
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dir === 'prev' ? 'Earlier' : 'Later'}
      accessibilityState={{ disabled: off }}
      disabled={off}
      hitSlop={10}
      onPress={() => target !== null && onPress(target)}
      style={{ paddingHorizontal: 12, paddingVertical: 4, opacity: off ? 0.25 : 1 }}
    >
      <Title color={colors.royalLight}>{dir === 'prev' ? '‹' : '›'}</Title>
    </Pressable>
  )
}

function rowDetail(r: BoardRow, period: BoardPeriod): string {
  if (period === 'class') {
    return `${r.correct} of 5 right${r.beatHouse ? ', beat the House' : ''}${r.perfects ? ', 5 of 5' : ''}`
  }
  const classes = `${r.classes} class${r.classes === 1 ? '' : 'es'}`
  return `${classes}, ${r.correct} right, beat the House ${r.beatHouse}x${r.perfects ? `, 5 of 5 ${r.perfects}x` : ''}`
}

function Row({ r, period, mine }: { r: BoardRow; period: BoardPeriod; mine: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel={`Rank ${r.rank}, ${r.name ?? shortAddress(r.wallet)}${mine ? ', you' : ''}, ${r.points} points`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        paddingHorizontal: mine ? 10 : 0,
        borderRadius: 12,
        backgroundColor: mine ? colors.royalDeep : 'transparent',
      }}
    >
      <Mono size={16} color={r.rank <= 3 ? colors.gold : colors.mutedDark} style={{ width: 34 }}>
        #{r.rank}
      </Mono>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Strong numberOfLines={1}>{r.name ?? shortAddress(r.wallet)}</Strong>
          {r.name ? <Muted>{shortAddress(r.wallet)}</Muted> : null}
          {mine ? <Pill text="You" color={colors.paper} /> : null}
          {r.seeker ? <Pill text="Seeker" color={colors.gold} /> : null}
        </View>
        <Muted numberOfLines={1}>{rowDetail(r, period)}</Muted>
      </View>
      <Mono size={18} color={colors.gold}>
        {r.points}
      </Mono>
    </View>
  )
}

function heading(b: LeaderboardResponse): { title: string; detail: string } {
  const players = `${b.players} player${b.players === 1 ? '' : 's'}`
  if (b.period === 'class') {
    if (b.classId === null) return { title: 'Class boards', detail: '' }
    const pre = isPreseason(b.classId) ? ', pre-season' : ''
    if (b.classStatus !== 'settled') {
      return {
        title: `Class ${b.classId}${pre}`,
        detail: b.settlesAt ? `Results ${localDateTime(b.settlesAt)} your time` : 'Waiting for results',
      }
    }
    return { title: `Class ${b.classId}${pre}`, detail: players }
  }
  const settled = `${b.classesCounted} class${b.classesCounted === 1 ? '' : 'es'} settled`
  if (b.period === 'week' && b.weekStart !== null) {
    return { title: `Week of ${utcDate(b.weekStart)}`, detail: `${settled}, ${players}` }
  }
  return { title: 'Season 1', detail: `${settled}, ${players}` }
}

function Empty({ b, now }: { b: LeaderboardResponse; now: number }) {
  if (b.league === 'seeker' && b.players === 0) {
    return (
      <Panel>
        <Strong>Seeker league</Strong>
        <Body color={colors.mutedDark}>
          Players who verify a Seeker Genesis Token appear here, one entry per token. It ranks the same classes as the
          global league.
        </Body>
      </Panel>
    )
  }
  const seasonStart = opensAt(SEASON_ONE_FIRST_CLASS)
  if (b.period === 'class' && b.classId === null) {
    return (
      <Panel>
        <Body>No class has settled yet. Class 1 results land {localDateTime(settlesAt(1))} your time.</Body>
      </Panel>
    )
  }
  if (b.period !== 'class' && b.classesCounted === 0) {
    return (
      <Panel>
        <Body>
          {now < seasonStart
            ? `Season 1 starts with class ${SEASON_ONE_FIRST_CLASS}, ${localDateTime(seasonStart)} your time. Classes 1 to 3 are pre-season: each has a class board, but they count toward no week.`
            : 'No class this week has settled yet. Results land 24 hours after a class opens.'}
        </Body>
      </Panel>
    )
  }
  if (b.players === 0 && b.classStatus === 'settled') {
    return (
      <Panel>
        <Body color={colors.mutedDark}>No one locked this class.</Body>
      </Panel>
    )
  }
  if (b.players === 0 && b.period !== 'class') {
    return (
      <Panel>
        <Body color={colors.mutedDark}>No one has scored yet.</Body>
      </Panel>
    )
  }
  return null
}

export function BoardsScreen() {
  const session = useSession()
  const [league, setLeague] = useState<League>('global')
  const [period, setPeriod] = useState<BoardPeriod>('week')
  const [ref, setRef] = useState<number | null>(null)
  const q = useLeaderboard(league, period, ref)
  const b = q.data && q.data.league === league && q.data.period === period ? q.data : null
  const now = useNow(60_000)
  const pinned = b?.me && !b.rows.some((r) => r.wallet === b.me?.wallet) ? b.me : null
  const head = b ? heading(b) : null

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 14 }}
        refreshControl={
          <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.royalLight} />
        }
      >
        <Display>Boards</Display>
        <Segmented
          label="Period"
          value={period}
          onChange={(p) => {
            setPeriod(p)
            setRef(null)
          }}
          options={[
            { key: 'week', label: 'Week' },
            { key: 'class', label: 'Class' },
            { key: 'all', label: 'Season' },
          ]}
        />
        <Segmented
          label="League"
          value={league}
          onChange={setLeague}
          options={[
            { key: 'global', label: 'Global' },
            { key: 'seeker', label: 'Seeker' },
          ]}
        />
        {q.error && !b ? <ErrorBox message={errorText(q.error)} onRetry={() => q.refetch()} /> : null}
        {!b ? <Loading /> : null}
        {b && head ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              {b.period !== 'all' ? <Arrow dir="prev" target={b.prev} onPress={setRef} /> : <View />}
              <View style={{ alignItems: 'center', flex: 1 }}>
                <Title center>{head.title}</Title>
                {head.detail ? <Muted center>{head.detail}</Muted> : null}
              </View>
              {b.period !== 'all' ? <Arrow dir="next" target={b.next} onPress={setRef} /> : <View />}
            </View>
            <Empty b={b} now={now} />
            {b.rows.length > 0 ? (
              <Panel style={{ gap: 0, paddingVertical: 6 }}>
                {b.rows.map((r) => (
                  <Row key={r.wallet} r={r} period={b.period} mine={r.wallet === session?.wallet} />
                ))}
                {pinned ? (
                  <>
                    <Muted center>...</Muted>
                    <Row r={pinned} period={b.period} mine />
                  </>
                ) : null}
              </Panel>
            ) : null}
            {!session && b.rows.length > 0 ? (
              <Muted center>Sign in on the Me tab to see your own rank.</Muted>
            ) : null}
            {session && b.rows.length > 0 && !b.me ? (
              <Muted center>You are not on this board yet. Lock a class to get ranked when it settles.</Muted>
            ) : null}
            <Muted center>
              100 points a correct call, +50 when the House got it wrong, +200 for 5 of 5, times the early-call
              multiplier, plus 10 a streak day.
            </Muted>
          </>
        ) : null}
        <Attribution />
      </ScrollView>
    </SafeAreaView>
  )
}
