// The share card: a square image of a settled class, your call against each outcome and your
// score against the House, captured from a view and sent to the Android share sheet.

import type { Call, ClassView, MyLock, MyScore, Outcome } from '@graduates/shared'
import * as Sharing from 'expo-sharing'
import { useRef, useState, type ComponentRef } from 'react'
import { Modal, View } from 'react-native'
import { captureRef } from 'react-native-view-shot'

import { utcDate } from '@/features/game/format'
import { callWord } from '@/features/game/ui/evidence-card'
import { Body, Button, Label, Mono, Muted, Strong, Title } from '@/features/game/ui/type'
import { colors } from '@/theme/brand'

const SIZE = 340
const OUTCOME_WORD: Record<Outcome, string> = { S: 'Survived', R: 'Rugged', V: 'Void' }

function Mark({ call, outcome }: { call: Call | null; outcome: Outcome | null }) {
  const right = call !== null && outcome !== null && outcome !== 'V' && call === outcome
  const voided = outcome === 'V' || outcome === null
  const bg = voided ? colors.lineDark : right ? colors.survive : colors.rug
  return (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: 6,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Strong allowFontScaling={false} size={13} color={colors.ink}>
        {voided ? '-' : right ? '✓' : '✗'}
      </Strong>
    </View>
  )
}

function houseLine(score: MyScore): string {
  const house = `the House got ${score.houseCorrect}`
  if (score.vsHouse > 0) return `Beat the House (${house})`
  if (score.vsHouse < 0) return `The House did better (${house})`
  return `Level with the House (${house})`
}

/**
 * The image itself. Plain views and brand fonts, so the capture matches the app. It is a fixed
 * square, so its text ignores the system font size; the app around it still scales.
 */
export function ShareCard({ cls, lock, score }: { cls: ClassView; lock: MyLock; score: MyScore }) {
  return (
    <View
      collapsable={false}
      style={{
        width: SIZE,
        height: SIZE,
        backgroundColor: colors.ink,
        borderRadius: 24,
        padding: 20,
        justifyContent: 'space-between',
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Label allowFontScaling={false} color={colors.royalLight}>
          Graduates
        </Label>
        <Label allowFontScaling={false}>{utcDate(cls.opensAt)}</Label>
      </View>
      <View style={{ gap: 2 }}>
        <Title allowFontScaling={false} size={26}>
          Class {cls.id}
        </Title>
        <Strong allowFontScaling={false} color={colors.gold}>
          {score.correct} of 5 right, {score.points} points
        </Strong>
      </View>
      <View style={{ gap: 7 }}>
        {cls.cards.map((c, i) => {
          const call = (lock.calls[i] ?? null) as Call | null
          const outcome = c.result?.outcome ?? null
          return (
            <View key={c.mint} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Mark call={call} outcome={outcome} />
              <Strong allowFontScaling={false} size={14} numberOfLines={1} style={{ flex: 1 }}>
                {c.symbol ?? 'Unnamed'}
              </Strong>
              <Muted allowFontScaling={false} size={12}>
                {call ? `You ${callWord(call)}` : ''}
              </Muted>
              <Mono
                allowFontScaling={false}
                size={12}
                color={outcome === 'S' ? colors.survive : outcome === 'R' ? colors.rug : colors.mutedDark}
              >
                {outcome ? OUTCOME_WORD[outcome] : 'Pending'}
                {c.result?.moon ? ', Moon' : ''}
              </Mono>
            </View>
          )
        })}
      </View>
      <View style={{ gap: 2 }}>
        <Body allowFontScaling={false} size={13}>
          {houseLine(score)}
        </Body>
        <Muted allowFontScaling={false} size={11}>
          A new class every 12 hours on Solana Seeker. Powered by Coingecko API.
        </Muted>
      </View>
    </View>
  )
}

/** "Share your result": a preview of the card, then the Android share sheet. */
export function ShareResult({ cls, lock, score }: { cls: ClassView; lock: MyLock; score: MyScore }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const card = useRef<ComponentRef<typeof View>>(null)

  async function share() {
    setBusy(true)
    setError(null)
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.')
      const uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: 1080 })
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: `Share your class ${cls.id} result` })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not share the image.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button kind="secondary" label="Share your result" onPress={() => setOpen(true)} />
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(5, 6, 12, 0.92)',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            gap: 16,
          }}
        >
          <View ref={card} collapsable={false}>
            <ShareCard cls={cls} lock={lock} score={score} />
          </View>
          {error ? <Body color={colors.rug}>{error}</Body> : null}
          <View style={{ width: SIZE, gap: 10 }}>
            <Button label="Share image" busy={busy} onPress={() => void share()} />
            <Button kind="ghost" label="Close" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  )
}
