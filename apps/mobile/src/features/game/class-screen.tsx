// The open class: five evidence cards to call, a lock sheet that signs the calls, and the locked
// state with the optional seal on Solana. Before class 1, and between classes, it points to practice.

import { explorerTx, isPreseason, multiplierAt, type Call, type ClassView, type MyLock } from '@graduates/shared'
import { useStore } from '@nanostores/react'
import { useRouter } from 'expo-router'
import { atom } from 'nanostores'
import { useEffect, useState } from 'react'
import { Linking, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { errorText, useSession } from '@/features/api/api'
import { useCurrentClass, useLock, useSeal, useSignIn } from '@/features/game/data-access'
import { duration, localTime, utcTime } from '@/features/game/format'
import { callWord, type DeckCard } from '@/features/game/ui/evidence-card'
import { SwipeDeck } from '@/features/game/ui/swipe-deck'
import { PushPrompt } from '@/features/push/push-prompt'
import {
  Attribution,
  Body,
  Button,
  Display,
  ErrorBox,
  Label,
  Loading,
  Mono,
  Muted,
  Panel,
  Pill,
  Strong,
  Title,
} from '@/features/game/ui/type'
import { colors } from '@/theme/brand'

export function useNow(everyMs = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), everyMs)
    return () => clearInterval(t)
  }, [everyMs])
  return now
}

export function ClassScreen() {
  const q = useCurrentClass()
  const router = useRouter()
  const now = useNow()

  if (q.isLoading) return <Loading />
  if (q.error || !q.data) {
    return (
      <Page>
        <ErrorBox message={errorText(q.error)} onRetry={() => q.refetch()} />
      </Page>
    )
  }
  const { class: cls, next } = q.data
  if (!cls || cls.status === 'skipped') {
    return (
      <Page refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
        <View style={{ gap: 6 }}>
          <Label>{cls ? `Class ${cls.id}` : 'Graduates'}</Label>
          <Display>{cls ? 'No class this round' : `Class ${next.id} opens soon`}</Display>
          <Body color={colors.mutedDark}>
            {cls
              ? 'Not enough fresh graduates passed the filters for this class. The next one opens at the usual time.'
              : 'Every 12 hours, five tokens that just graduated from a Solana launchpad. Call each one Survive or Rug, lock your calls with your wallet, and see who was right 24 hours later.'}
          </Body>
        </View>
        <Panel>
          <Label>Class {next.id} opens in</Label>
          <Display size={40}>{duration(next.opensAt - now)}</Display>
          <Muted>
            {localTime(next.opensAt)} your time ({utcTime(next.opensAt)})
          </Muted>
        </Panel>
        <Button label="Practice on settled tokens" onPress={() => router.push('/class/practice')} />
        {next.id > 2 ? (
          <Button
            kind="secondary"
            label={`Class ${next.id - 2} results`}
            onPress={() => router.push(`/class/${next.id - 2}`)}
          />
        ) : null}
      </Page>
    )
  }
  return <OpenClass cls={cls} now={now} refetch={() => q.refetch()} refreshing={q.isRefetching} />
}

function Page({
  children,
  refreshing,
  onRefresh,
}: {
  children: React.ReactNode
  refreshing?: boolean
  onRefresh?: () => void
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 16, flexGrow: 1 }}
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.royalLight} />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  )
}

function ClassHeader({ cls, now }: { cls: ClassView; now: number }) {
  const left = cls.locksAt - now
  const m = cls.status === 'open' ? multiplierAt(now, cls.opensAt) : 1
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Display>Class {cls.id}</Display>
        <Pill text={isPreseason(cls.id) ? 'Pre-season' : 'Season 1'} color={colors.gold} />
      </View>
      <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
        <View>
          <Label>Locks in</Label>
          <Mono>{left > 0 ? duration(left) : 'Locked'}</Mono>
        </View>
        <View>
          <Label>Multiplier now</Label>
          <Mono color={m > 1.4 ? colors.gold : colors.paper}>x{m.toFixed(2)}</Mono>
        </View>
        <View>
          <Label>Players locked</Label>
          <Mono>{cls.lockers}</Mono>
        </View>
      </View>
    </View>
  )
}

export function OpenClass({
  cls,
  now,
  refetch,
  refreshing,
}: {
  cls: ClassView
  now: number
  refetch: () => void
  refreshing: boolean
}) {
  const router = useRouter()
  const lock = cls.me?.lock ?? null
  if (lock) {
    return (
      <Page refreshing={refreshing} onRefresh={refetch}>
        <ClassHeader cls={cls} now={now} />
        <LockedPanel cls={cls} lock={lock} />
        <Button kind="secondary" label="Practice while you wait" onPress={() => router.push('/class/practice')} />
        {cls.id > 1 ? (
          <Button
            kind="ghost"
            label={`Class ${cls.id - 1} results`}
            onPress={() => router.push(`/class/${cls.id - 1}`)}
          />
        ) : null}
        <Attribution />
      </Page>
    )
  }
  return <CallDeck cls={cls} now={now} />
}

/** Calls in progress, per class, so a remount (sign-in, a wallet hop) never loses them. */
const $draftCalls = atom<Record<number, Call[]>>({})

function useDraftCalls(classId: number): [Call[], (next: Call[] | ((xs: Call[]) => Call[])) => void] {
  const all = useStore($draftCalls)
  const calls = all[classId] ?? []
  const set = (next: Call[] | ((xs: Call[]) => Call[])) => {
    const current = $draftCalls.get()[classId] ?? []
    $draftCalls.set({ ...$draftCalls.get(), [classId]: typeof next === 'function' ? next(current) : next })
  }
  return [calls, set]
}

function CallDeck({ cls, now }: { cls: ClassView; now: number }) {
  const [calls, setCalls] = useDraftCalls(cls.id)
  const cards: DeckCard[] = cls.cards.map((c) => ({ ...c, result: null }))
  const done = calls.length >= cards.length && cards.length > 0

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <View style={{ flex: 1, padding: 16, gap: 12 }}>
        <ClassHeader cls={cls} now={now} />
        {done ? (
          <LockSheet cls={cls} cards={cards} calls={calls} onUndo={() => setCalls(calls.slice(0, -1))} now={now} />
        ) : (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Muted>Swipe right for Survive, left for Rug</Muted>
              {calls.length > 0 ? (
                <Pressable accessibilityRole="button" onPress={() => setCalls(calls.slice(0, -1))} hitSlop={10}>
                  <Strong color={colors.royalLight}>Undo</Strong>
                </Pressable>
              ) : null}
            </View>
            <SwipeDeck cards={cards} index={calls.length} onCall={(c) => setCalls((xs) => [...xs, c])} />
          </>
        )}
      </View>
    </SafeAreaView>
  )
}

function LockSheet({
  cls,
  cards,
  calls,
  onUndo,
  now,
}: {
  cls: ClassView
  cards: DeckCard[]
  calls: Call[]
  onUndo: () => void
  now: number
}) {
  const session = useSession()
  const signIn = useSignIn()
  const lock = useLock(cls)
  const error = signIn.error ?? lock.error
  const busy = signIn.isPending || lock.isPending
  const m = multiplierAt(now, cls.opensAt)

  const go = async () => {
    try {
      if (!session) await signIn.mutateAsync()
      await lock.mutateAsync(calls)
    } catch {
      // shown below
    }
  }

  return (
    <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
      <Title>Your calls</Title>
      <Panel>
        {cards.map((c, i) => (
          <View key={c.mint} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Strong numberOfLines={1} style={{ flex: 1 }}>
              {i + 1}. {c.symbol ?? 'Unnamed'}
            </Strong>
            <Muted style={{ marginRight: 10 }}>House {callWord(c.house)}</Muted>
            <Pill text={callWord(calls[i] as Call)} color={calls[i] === 'S' ? colors.survive : colors.rug} filled />
          </View>
        ))}
      </Panel>
      <Body color={colors.mutedDark}>
        Locking signs a free message with your wallet. No transaction is sent and nothing is spent. Calls locked now
        earn x{m.toFixed(2)}; the multiplier falls to x1.00 at lock.
      </Body>
      {error ? <ErrorBox message={errorText(error)} /> : null}
      <Button label={session ? 'Sign to lock' : 'Sign in and lock'} busy={busy} onPress={go} />
      <Button kind="ghost" label="Change the last call" onPress={onUndo} disabled={busy} />
      <Attribution />
    </ScrollView>
  )
}

function LockedPanel({ cls, lock }: { cls: ClassView; lock: MyLock }) {
  const seal = useSeal(cls)
  const sealed = lock.sealedAt !== null
  const sealSig = lock.sealSig
  return (
    <>
      <Panel style={{ borderColor: colors.royal }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Title>Locked</Title>
          <Pill text={`x${lock.multiplier.toFixed(2)}`} color={colors.gold} />
        </View>
        {cls.cards.map((c, i) => (
          <View key={c.mint} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Strong numberOfLines={1} style={{ flex: 1 }}>
              {i + 1}. {c.symbol ?? 'Unnamed'}
            </Strong>
            <Pill
              text={callWord(lock.calls[i] as Call)}
              color={lock.calls[i] === 'S' ? colors.survive : colors.rug}
              filled
            />
          </View>
        ))}
        <Muted>
          Results at {localTime(cls.settlesAt)} your time ({utcTime(cls.settlesAt)}).
        </Muted>
      </Panel>
      <PushPrompt />
      <Panel>
        <Label>Seal on Solana (optional)</Label>
        {sealed ? (
          <>
            <Body>
              {"Your lock's hash is on the Graduates program on devnet, timestamped before the class locked."}
            </Body>
            {sealSig ? (
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL(explorerTx(sealSig))}>
                <Strong color={colors.royalLight}>View the seal on Solana Explorer</Strong>
              </Pressable>
            ) : null}
          </>
        ) : (
          <>
            <Body color={colors.mutedDark}>
              Writes a hash of your signed calls to the Graduates program on devnet, so anyone can check them later. If
              your wallet has no devnet SOL, a little is sent to it first.
            </Body>
            <Muted>
              Your wallet has to be on devnet for this one step: in Phantom, turn on Testnet Mode; in Solflare, switch
              the network to Devnet. Your lock does not need it.
            </Muted>
            {seal.error ? <ErrorBox message={errorText(seal.error)} /> : null}
            <Button kind="secondary" label="Seal on Solana" busy={seal.isPending} onPress={() => seal.mutate(lock)} />
          </>
        )}
      </Panel>
    </>
  )
}
