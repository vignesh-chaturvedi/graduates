// The class clock. Every time is a Unix timestamp in seconds, UTC.

/** Class 1 opens Thu 10 Dec 2026 13:00 UTC. */
export const CLASS_ONE_OPENS_AT = 1_796_907_600;
/** A new class opens every 12 hours, at 01:00 and 13:00 UTC. */
export const CLASS_EVERY_SEC = 12 * 3600;
/** Calls are taken for 12 hours, so exactly one class is open at any time. */
export const CALLS_OPEN_SEC = 12 * 3600;
/** A class settles 24 hours after it opens. */
export const SETTLE_AFTER_SEC = 24 * 3600;
/** Calls locked in the first 30 minutes earn the full early-call multiplier. */
export const EARLY_CALL_SEC = 30 * 60;
/** The slate is built 15 minutes before the class opens. */
export const SLATE_LEAD_SEC = 15 * 60;
/** Classes 1 to 3 are pre-season; Season 1 starts with class 4 (Sat 12 Dec 01:00 UTC). */
export const SEASON_ONE_FIRST_CLASS = 4;

export const opensAt = (classId: number): number => CLASS_ONE_OPENS_AT + (classId - 1) * CLASS_EVERY_SEC;
export const locksAt = (classId: number): number => opensAt(classId) + CALLS_OPEN_SEC;
export const settlesAt = (classId: number): number => opensAt(classId) + SETTLE_AFTER_SEC;

/** The class taking calls at time `t`, or 0 before class 1 opens. */
export function classOpenAt(t: number): number {
  if (t < CLASS_ONE_OPENS_AT) return 0;
  return Math.floor((t - CLASS_ONE_OPENS_AT) / CLASS_EVERY_SEC) + 1;
}

/** The next class to open after time `t`. */
export const nextClassAfter = (t: number): number => classOpenAt(t) + 1;

export const isPreseason = (classId: number): boolean => classId < SEASON_ONE_FIRST_CLASS;

/** Days since the Unix epoch, counted in UTC. */
export const utcDay = (t: number): number => Math.floor(t / 86400);

/** Monday 00:00 UTC of the week that contains `t`. Weeks run Monday to Sunday. */
export function weekStart(t: number): number {
  const day = utcDay(t);
  const sinceMonday = (day + 3) % 7; // 1 Jan 1970 was a Thursday
  return (day - sinceMonday) * 86400;
}

/** ISO 8601 in UTC without milliseconds, as used in signed messages: 2026-12-11T13:04:12Z. */
export const isoSec = (t: number): string => new Date(t * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
