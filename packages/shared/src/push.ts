// Push settings shared by the app and the Worker: the channels, the default quiet hours and the
// rule for when a push may be shown in a player's own time zone.

export const PUSH_CHANNELS = ['classes', 'reminders', 'prizes'] as const;
export type PushChannel = (typeof PUSH_CHANNELS)[number];

/** The lock reminder stays off until a player turns it on. */
export const DEFAULT_PUSH_CHANNELS: readonly PushChannel[] = ['classes', 'prizes'];

/** Quiet hours in minutes after local midnight: 23:00 to 08:00. Equal values mean no quiet hours. */
export const DEFAULT_QUIET_FROM = 23 * 60;
export const DEFAULT_QUIET_TO = 8 * 60;

/** The most pushes a player gets in any 24 hours, test pushes aside. */
export const PUSH_DAILY_CAP = 3;

const MINUTES_PER_DAY = 24 * 60;

/** Stored channels: null means the defaults, an empty string means none. */
export function parseChannels(raw: string | null | undefined): PushChannel[] {
  if (raw === null || raw === undefined) return [...DEFAULT_PUSH_CHANNELS];
  const wanted = new Set(raw.split(',').map((c) => c.trim()));
  return PUSH_CHANNELS.filter((c) => wanted.has(c));
}

export const channelsText = (channels: readonly PushChannel[]): string =>
  PUSH_CHANNELS.filter((c) => channels.includes(c)).join(',');

export const isPushChannel = (c: unknown): c is PushChannel =>
  typeof c === 'string' && (PUSH_CHANNELS as readonly string[]).includes(c);

export const isQuietMinutes = (m: unknown): m is number =>
  typeof m === 'number' && Number.isInteger(m) && m >= 0 && m < MINUTES_PER_DAY;

/** An Expo push token, as getExpoPushTokenAsync returns it. */
export const isPushToken = (s: unknown): s is string =>
  typeof s === 'string' && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/.test(s);

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, f);
  }
  return f;
}

/** True for an IANA time zone this runtime knows, such as Asia/Kolkata. */
export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > 64) return false;
  try {
    formatterFor(tz);
    return true;
  } catch {
    return false;
  }
}

/**
 * Minutes after local midnight at time `t` (Unix seconds), in the player's time zone when it is
 * known, otherwise with their last reported UTC offset, otherwise in UTC.
 */
export function localMinutes(t: number, timeZone: string | null, offsetMin: number | null): number {
  if (timeZone && isTimeZone(timeZone)) {
    const parts = formatterFor(timeZone).formatToParts(new Date(t * 1000));
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return (hour % 24) * 60 + minute;
  }
  const shifted = Math.floor(t / 60) + (offsetMin ?? 0);
  return ((shifted % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/** Whether a local minute falls in quiet hours. The window may wrap midnight (23:00 to 08:00). */
export function inQuietHours(minute: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? minute >= from && minute < to : minute >= from || minute < to;
}

/**
 * Seconds to wait until quiet hours end, or 0 when `t` is outside them. A push due in quiet hours is
 * delayed to the end of the window, never dropped for it.
 */
export function quietDelaySec(
  t: number,
  from: number,
  to: number,
  timeZone: string | null,
  offsetMin: number | null,
): number {
  const minute = localMinutes(t, timeZone, offsetMin);
  if (!inQuietHours(minute, from, to)) return 0;
  const minutesLeft = (to - minute + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return minutesLeft * 60 - (t % 60);
}

/** 23:00 style text for minutes after midnight. */
export const clockText = (m: number): string =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
