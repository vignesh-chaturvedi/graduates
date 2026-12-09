import { describe, expect, it } from 'vitest';
import {
  CLASS_ONE_OPENS_AT,
  classOpenAt,
  decideOutcome,
  houseCall,
  isoSec,
  isPreseason,
  locksAt,
  multiplierAt,
  opensAt,
  outcomeMasks,
  pickSlate,
  scoreCalls,
  settlesAt,
  shuffleSeeded,
  streakEndingOn,
  utcDay,
  weekStart,
  type OutcomeInput,
  type SlateCandidate,
} from '../src';

describe('class clock', () => {
  it('opens class 1 on Thu 10 Dec 13:00 UTC and Season 1 with class 4', () => {
    expect(isoSec(opensAt(1))).toBe('2026-12-10T13:00:00Z');
    expect(isoSec(locksAt(1))).toBe('2026-12-11T01:00:00Z');
    expect(isoSec(settlesAt(1))).toBe('2026-12-11T13:00:00Z');
    expect(isoSec(opensAt(4))).toBe('2026-12-12T01:00:00Z');
    expect(isPreseason(3)).toBe(true);
    expect(isPreseason(4)).toBe(false);
  });

  it('has exactly one class taking calls at any time', () => {
    expect(classOpenAt(CLASS_ONE_OPENS_AT - 1)).toBe(0);
    expect(classOpenAt(opensAt(1))).toBe(1);
    expect(classOpenAt(locksAt(1) - 1)).toBe(1);
    expect(classOpenAt(locksAt(1))).toBe(2);
    expect(classOpenAt(opensAt(14) + 3600)).toBe(14);
  });

  it('runs weeks Monday to Sunday in UTC', () => {
    expect(isoSec(weekStart(opensAt(4)))).toBe('2026-12-07T00:00:00Z');
    expect(isoSec(weekStart(opensAt(7)))).toBe('2026-12-07T00:00:00Z');
    const monday = Date.UTC(2026, 11, 14) / 1000;
    expect(weekStart(monday)).toBe(monday);
    expect(weekStart(monday - 1)).toBe(monday - 7 * 86400);
    expect(utcDay(monday + 86399)).toBe(utcDay(monday));
  });
});

describe('the House', () => {
  it('calls Survive at a GT Score of 75 or more', () => {
    expect(houseCall(75)).toBe('S');
    expect(houseCall(91.2)).toBe('S');
    expect(houseCall(74.99)).toBe('R');
    expect(houseCall(null)).toBe('R');
    expect(houseCall(undefined)).toBe('R');
  });
});

describe('outcome', () => {
  const base: OutcomeInput = {
    dex: 'pumpswap',
    p0: 1,
    liq0: 10_000,
    closes: [1, 0.9, 1.2, 1.1],
    pEnd: 1.1,
    liqEnd: 9_000,
    removedUsd: 0,
  };

  it('survives when nothing crosses a line', () => {
    expect(decideOutcome(base)).toMatchObject({ outcome: 'S', reason: 'survived', moon: false });
  });

  it('rugs at 20% of the T0 price or less, at any point in the window', () => {
    expect(decideOutcome({ ...base, closes: [1, 0.2, 0.9] })).toMatchObject({ outcome: 'R', reason: 'price' });
    expect(decideOutcome({ ...base, closes: [1, 0.2001, 0.9] }).outcome).toBe('S');
    expect(decideOutcome({ ...base, closes: [1, 0.8], pEnd: 0.15 })).toMatchObject({ outcome: 'R', reason: 'price' });
  });

  it('rugs when removals reach half of T0 liquidity on DEXes with liquidity events', () => {
    expect(decideOutcome({ ...base, removedUsd: 5_000 })).toMatchObject({ outcome: 'R', reason: 'liquidity', removedRatio: 0.5 });
    expect(decideOutcome({ ...base, removedUsd: 4_999 }).outcome).toBe('S');
    expect(decideOutcome({ ...base, dex: 'meteora-damm-v2', removedUsd: 7_000 }).reason).toBe('liquidity');
  });

  it('uses reserve and price drops together on other DEXes', () => {
    const raydium = { ...base, dex: 'raydium', removedUsd: null, liqEnd: 4_000 };
    expect(decideOutcome({ ...raydium, pEnd: 0.5, closes: [1, 0.5] })).toMatchObject({ outcome: 'R', reason: 'reserve' });
    expect(decideOutcome({ ...raydium, pEnd: 0.6, closes: [1, 0.6] }).outcome).toBe('S');
    expect(decideOutcome({ ...raydium, liqEnd: 6_000, pEnd: 0.3, closes: [1, 0.3] }).outcome).toBe('S');
  });

  it('falls back to the reserve rule when liquidity events cannot be read', () => {
    const r = decideOutcome({ ...base, removedUsd: null, liqEnd: 3_000, pEnd: 0.4, closes: [1, 0.4] });
    expect(r).toMatchObject({ outcome: 'R', reason: 'reserve', removedRatio: null });
  });

  it('marks a Moon at 2x or more and voids cards without prices', () => {
    expect(decideOutcome({ ...base, closes: [1, 2.5], pEnd: 2 })).toMatchObject({ outcome: 'S', moon: true, endRatio: 2 });
    expect(decideOutcome({ ...base, p0: null }).outcome).toBe('V');
    expect(decideOutcome({ ...base, p0: 0 }).outcome).toBe('V');
    expect(decideOutcome({ ...base, closes: [], pEnd: null }).outcome).toBe('V');
    expect(decideOutcome({ ...base, closes: [], pEnd: 0.9 }).outcome).toBe('S');
  });
});

describe('early-call multiplier', () => {
  const t0 = opensAt(14);
  it('is x1.5 for 30 minutes, then falls in a straight line to x1.0 at lock', () => {
    expect(multiplierAt(t0, t0)).toBe(1.5);
    expect(multiplierAt(t0 + 1800, t0)).toBe(1.5);
    expect(multiplierAt(t0 + 1800 + (43200 - 1800) / 2, t0)).toBe(1.25);
    expect(multiplierAt(t0 + 43199, t0)).toBe(1);
    expect(multiplierAt(t0 + 43200, t0)).toBe(1);
  });
});

describe('points', () => {
  it('adds the House bonus, the perfect bonus, the multiplier and the streak', () => {
    const s = scoreCalls(['S', 'R', 'R', 'S', 'R'], ['S', 'R', 'R', 'S', 'R'], ['R', 'R', 'R', 'R', 'R'], 1.5, 3);
    expect(s).toMatchObject({ correct: 5, houseCorrect: 3, vsHouse: 1, perfect: true, base: 800, streakBonus: 30 });
    expect(s.points).toBe(1230);
  });

  it('scores nothing on void cards and makes 5 of 5 impossible', () => {
    const s = scoreCalls(['S', 'R', 'R', 'S', 'R'], ['S', 'R', 'V', 'S', 'R'], ['S', 'R', 'R', 'S', 'R'], 1, 0);
    expect(s).toMatchObject({ scored: 4, correct: 4, houseCorrect: 4, vsHouse: 0, perfect: false, base: 400, points: 400 });
  });

  it('caps the streak bonus at 100 and records a loss to the House', () => {
    const s = scoreCalls(['R', 'R', 'R', 'R', 'R'], ['S', 'S', 'R', 'R', 'S'], ['S', 'S', 'S', 'R', 'S'], 1.2, 40);
    expect(s).toMatchObject({ correct: 2, houseCorrect: 4, vsHouse: -1, base: 250, streakBonus: 100, points: 400 });
  });

  it('counts consecutive UTC days with a lock', () => {
    expect(streakEndingOn(100, [100, 99, 99, 98, 96])).toBe(3);
    expect(streakEndingOn(100, [99])).toBe(0);
  });
});

describe('slate', () => {
  const c = (mint: string, gtScore: number | null, liquidityUsd: number): SlateCandidate => ({ mint, gtScore, liquidityUsd });

  it('needs five candidates with a GT Score', () => {
    expect(pickSlate([c('a', 80, 1), c('b', 70, 1), c('c', 60, 1), c('d', 50, 1), c('e', null, 1)], 1)).toBeNull();
  });

  it('takes two at 75 or more, two below, and the rest closest to 75', () => {
    const cands = [
      c('h1', 90, 10_000),
      c('h2', 80, 50_000),
      c('h3', 76, 5_000),
      c('l1', 40, 90_000),
      c('l2', 60, 20_000),
      c('l3', 74, 6_000),
      c('l4', 30, 30_000),
    ];
    const picked = pickSlate(cands, 14)!;
    expect(picked.map((p) => p.mint).sort()).toEqual(['h1', 'h2', 'l1', 'l3', 'l4']);
    expect(pickSlate(cands, 14)!.map((p) => p.mint)).toEqual(picked.map((p) => p.mint));
  });

  it('fills a short group with the candidates closest to 75', () => {
    const cands = [c('a', 20, 9), c('b', 30, 8), c('c', 70, 1), c('d', 72, 2), c('e', 65, 3), c('f', 10, 7)];
    expect(pickSlate(cands, 3)!.map((p) => p.mint).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('shuffles the same way for the same class number', () => {
    const xs = [1, 2, 3, 4, 5];
    expect(shuffleSeeded(xs, 7)).toEqual(shuffleSeeded(xs, 7));
    expect([...shuffleSeeded(xs, 7)].sort()).toEqual(xs);
    const orders = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => shuffleSeeded(xs, s).join('')));
    expect(orders.size).toBeGreaterThan(3);
  });
});

describe('ledger masks', () => {
  it('puts card i in bit i', () => {
    expect(outcomeMasks(['S', 'R', 'V', 'S', 'R'])).toEqual({ survived: 0b01001, void: 0b00100 });
  });
});
