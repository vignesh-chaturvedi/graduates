import { describe, expect, it } from 'vitest';
import { SEASON_ONE_FIRST_WEEK, assignRanks, isScheduledClass } from '../src/boards';
import { opensAt } from '../src/schedule';

describe('boards', () => {
  it('starts Season 1 in the week class 4 opens', () => {
    expect(SEASON_ONE_FIRST_WEEK).toBe(Date.UTC(2026, 11, 7) / 1000);
    expect(opensAt(4)).toBe(Date.UTC(2026, 11, 12, 1) / 1000);
  });

  it('counts only classes that keep the schedule', () => {
    expect(isScheduledClass(1, opensAt(1))).toBe(true);
    expect(isScheduledClass(4, opensAt(4))).toBe(true);
    expect(isScheduledClass(900, 1_796_823_460)).toBe(false);
    expect(isScheduledClass(0, opensAt(0))).toBe(false);
  });

  it('shares a rank only on equal points and equal correct calls', () => {
    const rows = [
      { wallet: 'a', points: 500, correct: 4 },
      { wallet: 'b', points: 500, correct: 4 },
      { wallet: 'c', points: 500, correct: 3 },
      { wallet: 'd', points: 100, correct: 1 },
    ];
    expect(assignRanks(rows).map((r) => r.rank)).toEqual([1, 1, 3, 4]);
    expect(assignRanks([])).toEqual([]);
  });
});
