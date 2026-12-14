// Me: sign in, streak, record against the House, class history, and links to notifications, data
// sources, wallet tools and settings.

import type { SeekerStatus } from '@graduates/shared'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Platform, Pressable, ScrollView, View } from 'react-native'
import { requestPinWidget } from 'react-native-android-widget'
import { SafeAreaView } from 'react-native-safe-area-context'

import { errorText, useSession } from '@/features/api/api'
import { useDeleteMyData, useMe, useSeekerVerify, useSignIn, useSignOut, useSources } from '@/features/game/data-access'
import { shortAddress } from '@/features/game/format'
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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>{children}</ScrollView>
    </SafeAreaView>
  )
}

function LinkRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ paddingVertical: 10 }}>
      <Strong color={colors.royalLight}>{label}</Strong>
    </Pressable>
  )
}

export function MeScreen() {
  const session = useSession()
  const me = useMe()
  const signIn = useSignIn()
  const signOut = useSignOut()
  const deleteData = useDeleteMyData()
  const router = useRouter()

  const confirmDelete = () =>
    Alert.alert(
      'Delete your data?',
      'This removes your calls, scores, streak, notification settings and sign-in from Graduates, and cannot be undone. Seals already on Solana devnet stay there.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteData.mutate() },
      ],
    )

  return (
    <Shell>
      <Display>Me</Display>
      {deleteData.isSuccess && !session ? (
        <Panel>
          <Strong>Your data was deleted</Strong>
          <Muted>Graduates no longer holds anything about that wallet. You can sign in again to start fresh.</Muted>
        </Panel>
      ) : null}
      {!session ? (
        <Panel>
          <Title>Sign in with your wallet</Title>
          <Body color={colors.mutedDark}>
            One signature, no transaction. It lets you lock calls, keep a streak and appear on the boards.
          </Body>
          {signIn.error ? <ErrorBox message={errorText(signIn.error)} /> : null}
          <Button label="Sign in" busy={signIn.isPending} onPress={() => signIn.mutate()} />
        </Panel>
      ) : (
        <>
          <Panel>
            <Label>Wallet</Label>
            {me.data?.skrName ? <Strong>{me.data.skrName}</Strong> : null}
            <Mono>{shortAddress(session.wallet)}</Mono>
          </Panel>
          {me.data ? <SeekerPanel status={me.data.seekerLeague} /> : null}
          {me.isLoading ? <Loading /> : null}
          {me.error ? <ErrorBox message={errorText(me.error)} onRetry={() => me.refetch()} /> : null}
          {me.data ? (
            <>
              <Panel>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <View>
                    <Label>Streak</Label>
                    <Mono size={24}>
                      {me.data.streakDays} day{me.data.streakDays === 1 ? '' : 's'}
                    </Mono>
                  </View>
                  <View>
                    <Label>Points</Label>
                    <Mono size={24} color={colors.gold}>
                      {me.data.totals.points ?? 0}
                    </Mono>
                  </View>
                </View>
                <View>
                  <Label>Against the House</Label>
                  <Body>
                    {me.data.totals.wins ?? 0} won, {me.data.totals.ties ?? 0} level, {me.data.totals.losses ?? 0} lost
                    over {me.data.totals.classes ?? 0} settled class{(me.data.totals.classes ?? 0) === 1 ? '' : 'es'}
                  </Body>
                </View>
              </Panel>
              <Panel>
                <Label>Classes</Label>
                {me.data.history.length === 0 ? (
                  <Muted>No locks yet. Your first class opens on the Class tab.</Muted>
                ) : null}
                {me.data.history.map((h) => (
                  <Pressable
                    key={h.classId}
                    accessibilityRole="button"
                    onPress={() => router.push(`/class/${h.classId}`)}
                    style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}
                  >
                    <Strong>Class {h.classId}</Strong>
                    <Muted>
                      {h.calls
                        .split('')
                        .map((c) => (c === 'S' ? 'S' : 'R'))
                        .join(' ')}
                    </Muted>
                    <Mono color={h.points === null ? colors.mutedDark : colors.gold}>
                      {h.points === null ? 'pending' : `${h.points}`}
                    </Mono>
                  </Pressable>
                ))}
              </Panel>
            </>
          ) : null}
          <Button kind="secondary" label="Sign out" busy={signOut.isPending} onPress={() => signOut.mutate()} />
          {deleteData.error ? <ErrorBox message={errorText(deleteData.error)} /> : null}
          <Button kind="ghost" label="Delete my data" busy={deleteData.isPending} onPress={confirmDelete} />
        </>
      )}
      <Panel>
        <LinkRow label="Notifications" onPress={() => router.push('/settings/notifications')} />
        {Platform.OS === 'android' ? <AddWidgetRow /> : null}
        <LinkRow label="Data sources" onPress={() => router.push('/me/sources')} />
        <LinkRow label="Privacy" onPress={() => router.push('/me/privacy')} />
        <LinkRow label="Terms" onPress={() => router.push('/me/terms')} />
        <LinkRow label="Wallet" onPress={() => router.push('/wallet')} />
        {/* The template's signing playground is for developers only. */}
        {__DEV__ ? <LinkRow label="Wallet tools" onPress={() => router.push('/tools')} /> : null}
        <LinkRow label="Settings" onPress={() => router.push('/settings')} />
      </Panel>
      <Attribution />
    </Shell>
  )
}

/** Asks the launcher to add the widget; launchers that cannot pin get the manual steps instead. */
function AddWidgetRow() {
  const [manual, setManual] = useState(false)
  return (
    <>
      <LinkRow
        label="Add the home-screen widget"
        onPress={() => {
          requestPinWidget({ widgetName: 'ClassStatus' })
            .then((ok) => setManual(!ok))
            .catch(() => setManual(true))
        }}
      />
      {manual ? <Muted>Long-press your home screen, tap Widgets, and drag Graduates onto it.</Muted> : null}
    </>
  )
}

const SEEKER_TEXT: Record<SeekerStatus['status'], string> = {
  verified: 'You also rank in the Seeker league, for every class you lock while this wallet holds the token.',
  none: 'No Seeker Genesis Token in this wallet. You play in the global league; the Seeker league is for Seeker owners, one entry per token.',
  moved: 'Your Genesis Token is now in another wallet that claimed it. You still play in the global league here.',
  unchecked: 'Seeker owners also rank in the Seeker league, one entry per Seeker Genesis Token.',
}

/** The Seeker league standing, decided on the server from mainnet; the app only asks it to check. */
function SeekerPanel({ status }: { status: SeekerStatus | undefined }) {
  const verify = useSeekerVerify()
  const s = verify.data ?? status
  const state = s?.status ?? 'unchecked'
  return (
    <Panel style={state === 'verified' ? { borderColor: colors.gold } : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Label>Seeker league</Label>
        {state === 'verified' ? <Pill text="Seeker" color={colors.gold} /> : null}
      </View>
      {state === 'verified' && s?.member !== null && s?.member !== undefined ? (
        <Strong>Seeker Genesis Token #{s.member}</Strong>
      ) : null}
      <Body color={colors.mutedDark}>{SEEKER_TEXT[state]}</Body>
      {verify.error ? <ErrorBox message={errorText(verify.error)} /> : null}
      {state !== 'verified' ? (
        <Button
          kind="secondary"
          label={state === 'unchecked' ? 'Check for a Seeker Genesis Token' : 'Check again'}
          busy={verify.isPending}
          onPress={() => verify.mutate()}
        />
      ) : null}
    </Panel>
  )
}

export function SourcesScreen() {
  const q = useSources()
  return (
    <Shell>
      <Display>Data sources</Display>
      <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://www.coingecko.com/en/api/')}>
        <Title color={colors.royalLight}>Powered by Coingecko API</Title>
      </Pressable>
      <Body color={colors.mutedDark}>
        Every card, House call and outcome comes from CoinGecko onchain data (Source: GeckoTerminal). Graduates reads it
        on a schedule from its own server; the app never holds a CoinGecko key.
      </Body>
      {q.isLoading ? <Loading /> : null}
      {q.data ? (
        <>
          <Panel>
            <Label>Rules v{q.data.rules.version}</Label>
            <Body>The House calls Survive at a GT Score of {q.data.rules.houseThreshold} or more.</Body>
            <Body>Rug: {q.data.rules.rug}.</Body>
            <Body>Moon: {q.data.rules.moon}.</Body>
            <Muted>{q.data.labels}</Muted>
          </Panel>
          {q.data.endpoints.map((e) => (
            <Panel key={e.endpoint}>
              <Mono size={12}>{e.endpoint}</Mono>
              <Body>{e.usedFor}</Body>
              <Muted>Shown in: {e.shownIn}</Muted>
            </Panel>
          ))}
          <Panel>
            <Label>Ledger program ({q.data.ledger.cluster})</Label>
            <Mono size={12}>{q.data.ledger.program}</Mono>
          </Panel>
        </>
      ) : null}
      <Attribution />
    </Shell>
  )
}
