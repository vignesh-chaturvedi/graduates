// One graduate's evidence card: CoinGecko data frozen at T0 (classes) or at the first hour (practice),
// the House's call, and optionally the player's call and the outcome.

import type { Call, CardResult, Evidence } from '@graduates/shared'
import { Image, View } from 'react-native'

import { authority, count, dexName, duration, pct, signedPct, usd } from '@/features/game/format'
import { Attribution, Body, Label, Mono, Muted, Pill, Strong, Title } from '@/features/game/ui/type'
import { colors, fonts } from '@/theme/brand'

export type DeckCard = {
  mint: string
  symbol: string | null
  name: string | null
  imageUrl: string | null
  house: Call
  evidence: Evidence
  result?: CardResult | null
}

const callColor = (c: Call) => (c === 'S' ? colors.survive : colors.rug)
export const callWord = (c: Call) => (c === 'S' ? 'Survive' : 'Rug')

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <View style={{ width: '50%', paddingVertical: 6, paddingRight: 8 }}>
      <Label>{label}</Label>
      <Mono size={16} style={{ marginTop: 2 }}>
        {value}
      </Mono>
      {sub ? <Muted size={11}>{sub}</Muted> : null}
    </View>
  )
}

const SUBSCORES: [string, string][] = [
  ['pool', 'Pool'],
  ['transaction', 'Trades'],
  ['creation', 'Creation'],
  ['info', 'Info'],
  ['holders', 'Holders'],
]

function SubScores({ details }: { details: Record<string, number | null> | null }) {
  if (!details) return null
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }} accessibilityLabel="GT Score parts">
      {SUBSCORES.map(([key, label]) => {
        const v = details[key]
        const w = typeof v === 'number' ? Math.max(0, Math.min(100, v)) : 0
        return (
          <View key={key} style={{ flex: 1 }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.lineDark, overflow: 'hidden' }}>
              <View style={{ width: `${w}%`, height: 4, backgroundColor: colors.gold }} />
            </View>
            <Muted size={10} style={{ marginTop: 3 }}>
              {label} {typeof v === 'number' ? Math.round(v) : 'n/a'}
            </Muted>
          </View>
        )
      })}
    </View>
  )
}

export function EvidenceCard({
  card,
  index,
  total,
  myCall,
}: {
  card: DeckCard
  index: number
  total: number
  myCall?: Call | null
}) {
  const e = card.evidence
  const freeze = e.atFreeze
  const first = e.firstHour
  const ageAtFreeze = e.takenAt && e.graduatedAt ? duration(e.takenAt - e.graduatedAt) : null
  const both = e.mintAuthority === 'no' && e.freezeAuthority === 'no'
  const top = e.topHolders
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.surfaceDark,
        borderColor: colors.lineDark,
        borderWidth: 1,
        borderRadius: 24,
        padding: 18,
        gap: 12,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {card.imageUrl ? (
          <Image
            source={{ uri: card.imageUrl }}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ink }}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.royalDeep }} />
        )}
        <View style={{ flex: 1 }}>
          <Title numberOfLines={1}>{card.symbol ?? 'Unnamed'}</Title>
          <Muted numberOfLines={1}>
            {card.name ?? 'No name'} · {dexName(e.dex)}
            {ageAtFreeze ? ` · graduated ${ageAtFreeze} earlier` : ''}
          </Muted>
        </View>
        <Muted>
          {index + 1} / {total}
        </Muted>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Pill text={`House: ${callWord(card.house)}`} color={callColor(card.house)} />
        {/* Rounded down: the House needs 75 or more, so a 74.5 must read 74, never 75 beside a Rug call. */}
        <Pill text={`GT Score ${typeof e.gtScore === 'number' ? Math.floor(e.gtScore) : 'n/a'}`} color={colors.gold} />
        {myCall ? <Pill text={`You: ${callWord(myCall)}`} color={callColor(myCall)} filled /> : null}
      </View>
      <SubScores details={e.gtDetails} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Stat
          label="Liquidity"
          value={usd(freeze?.liquidityUsd)}
          sub={first ? `first hour ${usd(first.liquidityUsd)}` : undefined}
        />
        <Stat label="Price since first hour" value={signedPct(e.priceSinceFirstHourPct)} />
        <Stat label="Holders" value={count(e.holders)} sub={`top 10 own ${pct(e.top10Pct)}`} />
        <Stat label="Developer holds" value={pct(e.devPct)} />
        <Stat
          label="Traders, last hour"
          value={count(freeze?.uniqueTradersH1)}
          sub={`${count(freeze?.buysH1)} buys, ${count(freeze?.sellsH1)} sells`}
        />
        <Stat
          label="Authorities"
          value={both ? 'Renounced' : authority(e.mintAuthority)}
          sub={both ? 'mint and freeze' : `freeze ${authority(e.freezeAuthority).toLowerCase()}`}
        />
        <Stat
          label="Big holders in profit"
          value={top && top.inProfit !== null ? `${top.inProfit} of ${top.count}` : 'n/a'}
          sub={top?.avgUnrealizedPnlPct != null ? `average ${signedPct(top.avgUnrealizedPnlPct, 0)}` : undefined}
        />
        <Stat
          label="First hour"
          value={first ? `${count(first.buysH1)} buys` : 'n/a'}
          sub={first ? `${count(first.uniqueTradersH1)} traders` : undefined}
        />
      </View>

      <View style={{ flex: 1 }} />
      <Body size={11} color={colors.mutedDark} style={{ fontFamily: fonts.body }}>
        The House calls Survive at a GT Score of 75 or more. Survive, Rug and the House are Graduates rules.
      </Body>
      <Attribution compact />
    </View>
  )
}

export function OutcomeLine({ result, myCall, house }: { result: CardResult; myCall?: Call | null; house: Call }) {
  const word = result.outcome === 'V' ? 'Void' : result.outcome === 'S' ? 'Survived' : 'Rugged'
  const color = result.outcome === 'V' ? colors.mutedDark : result.outcome === 'S' ? colors.survive : colors.rug
  const why =
    result.reason === 'price'
      ? 'price fell to 20% or less'
      : result.reason === 'liquidity'
        ? 'half the liquidity was pulled'
        : result.reason === 'reserve'
          ? 'reserves and price both halved'
          : result.reason === 'no_price'
            ? 'no price could be read'
            : 'held above the lines'
  const hit = myCall && result.outcome !== 'V' ? myCall === result.outcome : null
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Strong color={color} size={18}>
          {word}
        </Strong>
        {result.moon ? <Pill text="Moon" color={colors.gold} filled /> : null}
        {hit !== null ? (
          <Pill text={hit ? 'You were right' : 'You missed'} color={hit ? colors.survive : colors.rug} />
        ) : null}
        {result.outcome !== 'V' ? (
          <Pill text={house === result.outcome ? 'House right' : 'House wrong'} color={colors.mutedDark} />
        ) : null}
      </View>
      <Muted>{why}</Muted>
    </View>
  )
}
