// What the home-screen widget shows, read from the Graduates API with the stored session. Times are
// absolute ("locks 18:30") rather than countdowns, so the widget stays true between its 30-minute
// refreshes. The last good read is kept, so an offline refresh still shows something useful.

import { EARLY_CALL_SEC, type CurrentClassResponse } from '@graduates/shared'
import { createMMKV } from 'react-native-mmkv'

import { $session, api, type MeResponse } from '@/features/api/api'

export type WidgetData = {
  /** "Class 6" or "Class 1 opens soon". */
  title: string
  /** "Make your calls", "Locked: 3 Survive, 2 Rug", "Sign in to play". */
  status: string
  /** The player has locked the open class. */
  locked: boolean
  /** "x1.5 until 13:30" in the early window, then "Locks 01:00"; null between classes. */
  detail: string | null
  /** "Class 4: 4 of 5, +640", the player's latest settled class. */
  lastResult: string | null
  streakDays: number | null
  signedIn: boolean
  updatedAt: number
}

const store = createMMKV({ id: 'graduates-widget' })
const KEY = 'last'

const clock = (sec: number): string => {
  const d = new Date(sec * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayClock = (sec: number, now: number): string => {
  const sameDay = new Date(sec * 1000).toDateString() === new Date(now * 1000).toDateString()
  return sameDay ? clock(sec) : `${DAYS[new Date(sec * 1000).getDay()]} ${clock(sec)}`
}

export function widgetDataFrom(current: CurrentClassResponse, me: MeResponse | null, now: number): WidgetData {
  const cls = current.class
  const signedIn = me !== null
  const latest = me?.history.find((h) => h.points !== null) ?? null
  const lastResult = latest
    ? `Class ${latest.classId}: ${latest.correct ?? 0} of 5, +${latest.points}`
    : null
  const base = { lastResult, streakDays: me ? me.streakDays : null, signedIn, updatedAt: now }

  if (!cls || cls.status !== 'open') {
    return {
      ...base,
      title: `Class ${current.next.id} opens ${dayClock(current.next.opensAt, now)}`,
      status: signedIn ? 'Five new graduates to call' : 'Sign in to play',
      locked: false,
      detail: null,
    }
  }
  const lock = cls.me?.lock ?? null
  if (lock) {
    const survive = lock.calls.filter((c) => c === 'S').length
    return {
      ...base,
      title: `Class ${cls.id}`,
      status: `Locked: ${survive} Survive, ${5 - survive} Rug`,
      locked: true,
      detail: `Results ${dayClock(cls.settlesAt, now)}`,
    }
  }
  const earlyUntil = cls.opensAt + EARLY_CALL_SEC
  return {
    ...base,
    title: `Class ${cls.id}`,
    status: signedIn ? 'Make your calls' : 'Sign in to make your calls',
    locked: false,
    detail: now < earlyUntil ? `x1.5 until ${clock(earlyUntil)}, locks ${clock(cls.locksAt)}` : `Locks ${dayClock(cls.locksAt, now)}`,
  }
}

/** Forgets the stored read, as part of deleting the player's data from this phone. */
export const clearWidgetData = () => store.remove(KEY)

export function lastWidgetData(): WidgetData | null {
  try {
    const raw = store.getString(KEY)
    return raw ? (JSON.parse(raw) as WidgetData) : null
  } catch {
    return null
  }
}

/** Fresh data from the API, or the last good read when offline, or null before the first read. */
export async function loadWidgetData(): Promise<WidgetData | null> {
  const now = Math.floor(Date.now() / 1000)
  try {
    const signedIn = $session.get() !== null
    const [current, me] = await Promise.all([api.currentClass(), signedIn ? api.me().catch(() => null) : Promise.resolve(null)])
    const data = widgetDataFrom(current, me, now)
    store.set(KEY, JSON.stringify(data))
    return data
  } catch {
    return lastWidgetData()
  }
}
