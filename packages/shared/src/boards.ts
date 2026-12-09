// Board ranking, shared so the app and the Worker agree on ties.

import { CLASS_EVERY_SEC, CLASS_ONE_OPENS_AT, SEASON_ONE_FIRST_CLASS, opensAt, weekStart } from './schedule';

/** The first week of Season 1: the week class 4 opens in. */
export const SEASON_ONE_FIRST_WEEK = weekStart(opensAt(SEASON_ONE_FIRST_CLASS));

/**
 * A class that keeps the schedule: class N opens at its slot. Anything else in the database is a
 * test class and never counts on the boards.
 */
export const isScheduledClass = (id: number, opensAtSec: number): boolean =>
  id >= 1 && opensAtSec === CLASS_ONE_OPENS_AT + (id - 1) * CLASS_EVERY_SEC;

/**
 * Standard competition ranks (1, 2, 2, 4) for rows already sorted best first: rows with the same
 * points and the same number of correct calls share a rank.
 */
export function assignRanks<T extends { points: number; correct: number }>(sorted: readonly T[]): (T & { rank: number })[] {
  const out: (T & { rank: number })[] = [];
  sorted.forEach((row, i) => {
    const prev = out[i - 1];
    const tied = prev !== undefined && prev.points === row.points && prev.correct === row.correct;
    out.push({ ...row, rank: tied ? prev.rank : i + 1 });
  });
  return out;
}
