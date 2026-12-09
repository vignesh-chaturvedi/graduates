// Rules v1: the House, the outcome, the early-call multiplier, points and the slate picker.
// Survive, Rug, Moon and the House's calls are Graduates' own rules over CoinGecko data.

import { CALLS_OPEN_SEC, EARLY_CALL_SEC } from './schedule';

export type Call = 'S' | 'R';
/** S survived, R rugged, V void (no price could be read, so the card scores nothing for anyone). */
export type Outcome = Call | 'V';

export const RULES_VERSION = 1;

// The House

/** CoinGecko's pool megafilter treats a GT Score of 75 or more as good. */
export const HOUSE_THRESHOLD = 75;

/** The House calls Survive when the GT Score at T0 is 75 or more, Rug otherwise (or when there is no score). */
export function houseCall(gtScore: number | null | undefined, threshold = HOUSE_THRESHOLD): Call {
  return typeof gtScore === 'number' && gtScore >= threshold ? 'S' : 'R';
}

// The outcome

/** Rug when the price falls to 20% of its T0 price or less. */
export const RUG_PRICE_RATIO = 0.2;
/** Rug when liquidity removals add up to 50% of T0 liquidity or more. */
export const RUG_REMOVED_RATIO = 0.5;
/** On DEXes without liquidity events: Rug when reserves and price have both halved. */
export const RESERVE_DROP_RATIO = 0.5;
export const RESERVE_PRICE_RATIO = 0.5;
/** Moon badge (cosmetic): the token ends at 2x its T0 price or more. */
export const MOON_RATIO = 2;
/** DEXes whose liquidity removals CoinGecko reports as liquidity events. */
export const LIQUIDITY_EVENT_DEXES: readonly string[] = ['pumpswap', 'meteora-damm-v2'];

export type OutcomeInput = {
  /** GeckoTerminal DEX id of the reference pool. */
  dex: string | null;
  /** Price at T0 in USD. */
  p0: number | null;
  /** Pool liquidity at T0 in USD. */
  liq0: number | null;
  /** 5-minute closing prices from T0 to T0 + 24 h, in USD, in time order. */
  closes: number[];
  /** Last price at T0 + 24 h: the last close, or the pool's last trade price when nothing traded. */
  pEnd: number | null;
  /** Pool liquidity at settlement in USD. */
  liqEnd: number | null;
  /** Sum of liquidity removals between T0 and T0 + 24 h in USD; null when they could not be read. */
  removedUsd: number | null;
};

export type OutcomeReason = 'price' | 'liquidity' | 'reserve' | 'survived' | 'no_price';

export type OutcomeResult = {
  outcome: Outcome;
  reason: OutcomeReason;
  moon: boolean;
  /** Lowest price in the window over the T0 price. */
  minRatio: number | null;
  /** Price at T0 + 24 h over the T0 price. */
  endRatio: number | null;
  /** Liquidity removals over T0 liquidity, where the DEX reports them. */
  removedRatio: number | null;
};

const positive = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Rug if, between T0 and T0 + 24 h, the price falls to 20% of its T0 price or less (on 5-minute
 * closes), or liquidity removals add up to at least 50% of T0 liquidity. Removals come from
 * liquidity events on PumpSwap and Meteora DAMM v2 pools; on other DEXes (or when events cannot
 * be read) a reserve drop of 50% or more together with a price drop of 50% or more counts instead.
 * Otherwise Survive. Void when there is no T0 price or no price at all in the window.
 */
export function decideOutcome(i: OutcomeInput): OutcomeResult {
  const prices = i.closes.filter(positive);
  const end = positive(i.pEnd) ? i.pEnd : (prices[prices.length - 1] ?? null);
  if (!positive(i.p0) || end === null) {
    return { outcome: 'V', reason: 'no_price', moon: false, minRatio: null, endRatio: null, removedRatio: null };
  }
  const p0 = i.p0;
  const minRatio = Math.min(end, ...prices) / p0;
  const endRatio = end / p0;
  const usesEvents = i.dex !== null && LIQUIDITY_EVENT_DEXES.includes(i.dex) && i.removedUsd !== null;
  const removedRatio = usesEvents && positive(i.liq0) ? (i.removedUsd as number) / i.liq0 : null;
  const base = { minRatio, endRatio, removedRatio };

  if (minRatio <= RUG_PRICE_RATIO) return { outcome: 'R', reason: 'price', moon: false, ...base };
  if (removedRatio !== null && removedRatio >= RUG_REMOVED_RATIO) {
    return { outcome: 'R', reason: 'liquidity', moon: false, ...base };
  }
  if (!usesEvents && positive(i.liq0) && typeof i.liqEnd === 'number') {
    if (i.liqEnd <= i.liq0 * RESERVE_DROP_RATIO && endRatio <= RESERVE_PRICE_RATIO) {
      return { outcome: 'R', reason: 'reserve', moon: false, ...base };
    }
  }
  return { outcome: 'S', reason: 'survived', moon: endRatio >= MOON_RATIO, ...base };
}

// The early-call multiplier

export const EARLY_MULTIPLIER = 1.5;

/** x1.5 inside the first 30 minutes, then falling in a straight line to x1.0 at lock. Two decimals. */
export function multiplierAt(lockedAt: number, classOpensAt: number): number {
  const early = classOpensAt + EARLY_CALL_SEC;
  const lock = classOpensAt + CALLS_OPEN_SEC;
  if (lockedAt <= early) return EARLY_MULTIPLIER;
  if (lockedAt >= lock) return 1;
  const m = EARLY_MULTIPLIER - (EARLY_MULTIPLIER - 1) * ((lockedAt - early) / (lock - early));
  return Math.round(m * 100) / 100;
}

// Points

export const POINTS = {
  perCorrect: 100,
  /** For each correct call the House got wrong. */
  perHouseMiss: 50,
  /** For 5 correct calls out of 5 (impossible when a card is void). */
  perfect: 200,
  perStreakDay: 10,
  streakCap: 100,
} as const;

export type Score = {
  /** Cards that were not void. */
  scored: number;
  correct: number;
  houseCorrect: number;
  /** 1 when the player beat the House, 0 for a tie, -1 when the House did better. */
  vsHouse: 1 | 0 | -1;
  perfect: boolean;
  /** Points before the multiplier and the streak bonus. */
  base: number;
  streakBonus: number;
  points: number;
};

/**
 * 100 per correct call, +50 for each correct call the House got wrong, +200 for 5 of 5.
 * The class total is multiplied by the early-call multiplier, then +10 per streak day, up to +100.
 */
export function scoreCalls(
  calls: readonly Call[],
  outcomes: readonly Outcome[],
  house: readonly Call[],
  multiplier: number,
  streakDays: number,
): Score {
  let scored = 0;
  let correct = 0;
  let houseCorrect = 0;
  let houseMisses = 0;
  outcomes.forEach((o, i) => {
    if (o === 'V') return;
    scored += 1;
    const mine = calls[i] === o;
    const theirs = house[i] === o;
    if (mine) correct += 1;
    if (theirs) houseCorrect += 1;
    if (mine && !theirs) houseMisses += 1;
  });
  const perfect = outcomes.length === 5 && scored === 5 && correct === 5;
  const base = correct * POINTS.perCorrect + houseMisses * POINTS.perHouseMiss + (perfect ? POINTS.perfect : 0);
  const streakBonus = Math.min(POINTS.streakCap, Math.max(0, streakDays) * POINTS.perStreakDay);
  const vsHouse = correct > houseCorrect ? 1 : correct < houseCorrect ? -1 : 0;
  return {
    scored,
    correct,
    houseCorrect,
    vsHouse,
    perfect,
    base,
    streakBonus,
    points: Math.round(base * multiplier) + streakBonus,
  };
}

/**
 * Consecutive UTC days with at least one lock, ending on `day`. `lockDays` holds the UTC day
 * numbers (days since the epoch) on which the player locked, in any order, duplicates allowed.
 */
export function streakEndingOn(day: number, lockDays: Iterable<number>): number {
  const days = new Set(lockDays);
  let n = 0;
  while (days.has(day - n)) n += 1;
  return n;
}

// The slate

/** Candidate filters, tunable once after the data probe. Tiers relax them when a window is quiet. */
export const SLATE_TIERS = [
  { tier: 0, minLiquidityUsd: 5000, minUniqueTradersH1: 25, maxAgeSec: 12 * 3600 },
  { tier: 1, minLiquidityUsd: 3000, minUniqueTradersH1: 10, maxAgeSec: 12 * 3600 },
  { tier: 2, minLiquidityUsd: 3000, minUniqueTradersH1: 10, maxAgeSec: 24 * 3600 },
] as const;
/** Candidates graduated at least this long before T0, so their first hour is on record. */
export const SLATE_MIN_AGE_SEC = 3600;
/** A token is not used again within 7 days. */
export const SLATE_REUSE_SEC = 7 * 86400;

export type SlateCandidate = {
  mint: string;
  gtScore: number | null;
  liquidityUsd: number;
};

/** A small deterministic PRNG (mulberry32), so a class's card order can be reproduced from its number. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleSeeded<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  const rand = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

const byLiquidity = (a: SlateCandidate, b: SlateCandidate) =>
  b.liquidityUsd - a.liquidityUsd || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0);

/**
 * Two with a GT Score of 75 or more, two below 75, and the remaining candidate closest to 75.
 * Within each group the deepest pools come first. When a group is short, the remaining places go to
 * the candidates closest to 75. Order is shuffled with the class number as the seed.
 * Returns null when fewer than five candidates have a GT Score.
 */
export function pickSlate<T extends SlateCandidate>(candidates: readonly T[], classId: number, threshold = HOUSE_THRESHOLD): T[] | null {
  const scored = candidates.filter((c) => typeof c.gtScore === 'number' && Number.isFinite(c.gtScore));
  if (scored.length < 5) return null;
  const high = scored.filter((c) => (c.gtScore as number) >= threshold).sort(byLiquidity);
  const low = scored.filter((c) => (c.gtScore as number) < threshold).sort(byLiquidity);
  const picked = [...high.slice(0, 2), ...low.slice(0, 2)];
  const rest = scored
    .filter((c) => !picked.includes(c))
    .sort((a, b) => Math.abs((a.gtScore as number) - threshold) - Math.abs((b.gtScore as number) - threshold) || byLiquidity(a, b));
  while (picked.length < 5) picked.push(rest.shift() as T);
  return shuffleSeeded(picked, classId);
}

// Outcome masks for the ledger program: bit i is card i.

export function outcomeMasks(outcomes: readonly Outcome[]): { survived: number; void: number } {
  let survived = 0;
  let voided = 0;
  outcomes.forEach((o, i) => {
    if (o === 'S') survived |= 1 << i;
    if (o === 'V') voided |= 1 << i;
  });
  return { survived, void: voided };
}

export const callName = (c: Call): 'Survive' | 'Rug' => (c === 'S' ? 'Survive' : 'Rug');
