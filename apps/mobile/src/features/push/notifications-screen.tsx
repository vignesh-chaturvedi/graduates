// Settings, Notifications (graduates://settings/notifications): push on or off for this phone,
// what to send, quiet hours in the player's own time, and a test push.

import { clockText, type PushChannel } from '@graduates/shared'
import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { AppState, Linking, Pressable, ScrollView, Switch, View } from 'react-native'

import { errorText, useSession } from '@/features/api/api'
import { Body, Button, ErrorBox, Label, Mono, Muted, Panel, Strong } from '@/features/game/ui/type'
import {
  useDisablePush,
  useEnablePush,
  usePermission,
  usePushSettings,
  useTestPush,
  useUpdatePush,
} from '@/features/push/data-access'
import { colors } from '@/theme/brand'

const CHANNEL_ROWS: { id: PushChannel; title: string; detail: string }[] = [
  {
    id: 'classes',
    title: 'Class open, with results',
    detail: 'At 01:00 and 13:00 UTC: the new class and how your last one went.',
  },
  {
    id: 'reminders',
    title: 'Lock reminder',
    detail: 'Six hours after a class opens, if you have not locked it. At most one a day.',
  },
  { id: 'prizes', title: 'Prizes', detail: 'Seeker league prize news.' },
]

function ToggleRow({
  title,
  detail,
  value,
  disabled,
  onChange,
}: {
  title: string
  detail: string
  value: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Strong>{title}</Strong>
        <Muted>{detail}</Muted>
      </View>
      <Switch
        accessibilityLabel={title}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ false: colors.lineDark, true: colors.royal }}
        thumbColor={colors.paper}
      />
    </View>
  )
}

const HOUR = 60
const DAY = 24 * 60
const shift = (m: number, by: number) => (((m + by) % DAY) + DAY) % DAY

function Stepper({ label, value, disabled, onChange }: { label: string; value: number; disabled?: boolean; onChange: (m: number) => void }) {
  const step = (by: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${by < 0 ? 'one hour earlier' : 'one hour later'}`}
      disabled={disabled}
      onPress={() => onChange(shift(value, by))}
      hitSlop={6}
      style={({ pressed }) => ({
        borderColor: colors.lineDark,
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 6,
        opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Mono>{by < 0 ? '-1 h' : '+1 h'}</Mono>
    </Pressable>
  )
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Strong>{label}</Strong>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {step(-HOUR)}
        <Mono size={18}>{clockText(value)}</Mono>
        {step(HOUR)}
      </View>
    </View>
  )
}

export function NotificationsScreen() {
  const router = useRouter()
  const session = useSession()
  const settings = usePushSettings()
  const perm = usePermission()
  const enable = useEnablePush()
  const disable = useDisablePush()
  const update = useUpdatePush()
  const test = useTestPush()

  // Coming back from Android settings may have changed the permission.
  const refetchPermission = perm.refetch
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refetchPermission()
    })
    return () => sub.remove()
  }, [refetchPermission])

  const s = settings.data
  const blocked = perm.data ? !perm.data.granted && !perm.data.canAskAgain : false
  const on = Boolean(s?.enabled && perm.data?.granted)
  const busy = enable.isPending || disable.isPending

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.ink }} contentContainerStyle={{ padding: 16, gap: 14 }}>
      {!session ? (
        <Panel>
          <Body>Pushes follow your wallet. Sign in on the Me tab, then turn them on here.</Body>
          <Button label="Go to Me" onPress={() => router.push('/me')} />
        </Panel>
      ) : (
        <>
          {blocked ? (
            <Panel style={{ borderColor: colors.rug }}>
              <Strong>Notifications are blocked</Strong>
              <Body color={colors.mutedDark}>
                Android is not showing notifications from Graduates. Turn them on in Android settings, then come back.
              </Body>
              <Button kind="secondary" label="Open Android settings" onPress={() => void Linking.openSettings()} />
            </Panel>
          ) : null}
          <Panel>
            <ToggleRow
              title="Push notifications"
              detail={on ? 'On for this phone.' : 'Off. Turn on to get results without opening the app.'}
              value={on}
              disabled={busy || blocked || settings.isLoading}
              onChange={(v) => (v ? enable.mutate() : disable.mutate())}
            />
            {enable.error ? <ErrorBox message={errorText(enable.error)} /> : null}
            {disable.error ? <ErrorBox message={errorText(disable.error)} /> : null}
          </Panel>
          {settings.error ? <ErrorBox message={errorText(settings.error)} onRetry={() => settings.refetch()} /> : null}
          {s ? (
            <Panel>
              <Label>What to send</Label>
              {CHANNEL_ROWS.map((c) => (
                <ToggleRow
                  key={c.id}
                  title={c.title}
                  detail={c.detail}
                  value={s.channels.includes(c.id)}
                  disabled={!on || update.isPending}
                  onChange={(v) =>
                    update.mutate({ channels: v ? [...s.channels, c.id] : s.channels.filter((x) => x !== c.id) })
                  }
                />
              ))}
            </Panel>
          ) : null}
          {s ? (
            <Panel>
              <Label>Quiet hours</Label>
              <Body>
                {s.quietFrom === s.quietTo
                  ? 'None: pushes arrive at any hour.'
                  : `From ${clockText(s.quietFrom)} to ${clockText(s.quietTo)}, your time${s.timeZone ? ` (${s.timeZone})` : ''}.`}
              </Body>
              <Muted>A push due in quiet hours arrives when they end. At most three pushes a day.</Muted>
              <Stepper
                label="Start"
                value={s.quietFrom}
                disabled={!on || update.isPending}
                onChange={(m) => update.mutate({ quietFrom: m, quietTo: s.quietTo })}
              />
              <Stepper
                label="End"
                value={s.quietTo}
                disabled={!on || update.isPending}
                onChange={(m) => update.mutate({ quietFrom: s.quietFrom, quietTo: m })}
              />
              {update.error ? <ErrorBox message={errorText(update.error)} /> : null}
            </Panel>
          ) : null}
          <Panel>
            <Label>Test</Label>
            <Body color={colors.mutedDark}>Sends one push to this phone now. Tapping it opens your latest results.</Body>
            <Button
              kind="secondary"
              label="Send a test push"
              busy={test.isPending}
              disabled={!on}
              onPress={() => test.mutate()}
            />
            {test.data ? (
              <Muted>
                {test.data.sent ? 'Sent. It should arrive in a few seconds.' : `It did not go out: ${test.data.error ?? 'unknown error'}.`}
              </Muted>
            ) : null}
            {test.error ? <ErrorBox message={errorText(test.error)} /> : null}
          </Panel>
        </>
      )}
    </ScrollView>
  )
}
