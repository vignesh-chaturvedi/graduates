// The swipe deck: drag the top card right for Survive or left for Rug, or use the buttons
// (which TalkBack users reach directly). Haptics confirm each call.

import type { Call } from '@graduates/shared'
import * as Haptics from 'expo-haptics'
import { useEffect } from 'react'
import { Text, View, useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { EvidenceCard, type DeckCard } from '@/features/game/ui/evidence-card'
import { Button } from '@/features/game/ui/type'
import { colors, fonts } from '@/theme/brand'

function Stamp({ text, color, side }: { text: string; color: string; side: 'left' | 'right' }) {
  return (
    <View
      style={{
        position: 'absolute',
        top: 28,
        [side]: 22,
        borderWidth: 3,
        borderColor: color,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 4,
        transform: [{ rotate: side === 'left' ? '-12deg' : '12deg' }],
      }}
    >
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 26, color, letterSpacing: 2 }}>{text}</Text>
    </View>
  )
}

export function SwipeDeck({
  cards,
  index,
  onCall,
  disabled,
}: {
  cards: DeckCard[]
  index: number
  onCall: (call: Call) => void
  disabled?: boolean
}) {
  const { width } = useWindowDimensions()
  const tx = useSharedValue(0)

  useEffect(() => {
    tx.set(0)
  }, [index, tx])

  const decide = (call: Call) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined)
    onCall(call)
  }

  const fling = (dir: 1 | -1) => {
    'worklet'
    tx.set(
      withTiming(dir * width * 1.4, { duration: 180 }, (finished) => {
        if (finished) scheduleOnRN(decide, dir > 0 ? 'S' : 'R')
      }),
    )
  }

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .activeOffsetX([-12, 12])
    .failOffsetY([-24, 24])
    .onUpdate((e) => {
      tx.set(e.translationX)
    })
    .onEnd((e) => {
      const x = tx.get()
      const far = Math.abs(x) > width * 0.28 || Math.abs(e.velocityX) > 900
      if (far) fling((x !== 0 ? x : e.velocityX) > 0 ? 1 : -1)
      else tx.set(withSpring(0))
    })

  const topStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { rotate: `${tx.get() / 28}deg` }],
  }))
  const surviveStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.get(), [0, width * 0.22], [0, 1], Extrapolation.CLAMP),
  }))
  const rugStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.get(), [-width * 0.22, 0], [1, 0], Extrapolation.CLAMP),
  }))
  const nextStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(Math.abs(tx.get()), [0, width * 0.4], [0.95, 1], Extrapolation.CLAMP) }],
    opacity: interpolate(Math.abs(tx.get()), [0, width * 0.4], [0.5, 1], Extrapolation.CLAMP),
  }))

  const top = cards[index]
  const next = cards[index + 1]
  if (!top) return null

  return (
    <View style={{ flex: 1, gap: 14 }}>
      <View style={{ flex: 1 }}>
        {next ? (
          <Animated.View
            style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }, nextStyle]}
            pointerEvents="none"
          >
            <EvidenceCard card={next} index={index + 1} total={cards.length} />
          </Animated.View>
        ) : null}
        <GestureDetector gesture={pan}>
          <Animated.View key={index} style={[{ flex: 1 }, topStyle]}>
            <EvidenceCard card={top} index={index} total={cards.length} />
            <Animated.View
              style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, surviveStyle]}
              pointerEvents="none"
            >
              <Stamp text="SURVIVE" color={colors.survive} side="left" />
            </Animated.View>
            <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, rugStyle]} pointerEvents="none">
              <Stamp text="RUG" color={colors.rug} side="right" />
            </Animated.View>
          </Animated.View>
        </GestureDetector>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Button
          kind="rug"
          label="Rug"
          accessibilityHint={`Call ${top.symbol ?? 'this token'} a rug`}
          disabled={disabled}
          onPress={() => fling(-1)}
          style={{ flex: 1 }}
        />
        <Button
          kind="survive"
          label="Survive"
          accessibilityHint={`Call ${top.symbol ?? 'this token'} a survivor`}
          disabled={disabled}
          onPress={() => fling(1)}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  )
}
