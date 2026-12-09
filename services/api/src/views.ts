// Read models for the app: classes, cards and practice cards as the API returns them.

import { classAddress } from './chain';
import { getCards, type CardRow, type ClassRow } from './classes';
import {
  LEDGER_CLUSTER,
  LEDGER_PROGRAM_ID,
  isPreseason,
  multiplierAt,
  slateTag,
  type Call,
  type CardResult,
  type CardView,
  type ClassStatus,
  type ClassView,
  type Evidence,
  type MyLock,
  type MyScore,
  type Outcome,
  type OutcomeReason,
  type PracticeCard,
  type PricePath,
} from './shared';

type ResultColumns = {
  outcome: Outcome | null;
  reason: string | null;
  moon: number | null;
  p0: number | null;
  p_end: number | null;
  min_ratio: number | null;
  end_ratio: number | null;
  removed_ratio: number | null;
  path: string | null;
};

function parseJson<T>(s: string | null): T | null {
  if (!s) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

export function cardResult(r: ResultColumns): CardResult | null {
  if (!r.outcome) return null;
  return {
    outcome: r.outcome,
    reason: (r.reason ?? 'survived') as OutcomeReason,
    moon: r.moon === 1,
    p0: r.p0,
    pEnd: r.p_end,
    minRatio: r.min_ratio,
    endRatio: r.end_ratio,
    removedRatio: r.removed_ratio,
    path: parseJson<PricePath>(r.path),
  };
}

const EMPTY_EVIDENCE = (graduatedAt: number, dex: string | null): Evidence => ({
  v: 1,
  takenAt: 0,
  gtScore: null,
  gtDetails: null,
  gtVerified: null,
  holders: null,
  top10Pct: null,
  devPct: null,
  mintAuthority: null,
  freezeAuthority: null,
  isHoneypot: null,
  dex,
  graduatedAt,
  firstHour: null,
  atFreeze: null,
  priceSinceFirstHourPct: null,
  topHolders: null,
});

export function cardView(c: CardRow, settled: boolean): CardView {
  return {
    position: c.position,
    mint: c.mint,
    pool: c.pool,
    symbol: c.symbol,
    name: c.name,
    imageUrl: c.image_url,
    house: c.house_call,
    evidence: parseJson<Evidence>(c.evidence) ?? EMPTY_EVIDENCE(c.graduated_at, c.dex),
    result: settled ? cardResult(c) : null,
  };
}

export function classStatus(cls: ClassRow, now: number): ClassStatus {
  if (cls.status === 'skipped') return 'skipped';
  if (cls.status === 'settled') return 'settled';
  return now < cls.locks_at ? 'open' : 'locked';
}

type LockRow = {
  calls: string;
  locked_at: number;
  multiplier: number;
  lock_hash: string;
  seal_sig: string | null;
  sealed_at: number | null;
};
type ScoreRow = {
  correct: number;
  house_correct: number;
  vs_house: number;
  perfect: number;
  streak_days: number;
  points: number;
};

export function myLock(l: LockRow): MyLock {
  return {
    calls: l.calls.split('') as Call[],
    lockedAt: l.locked_at,
    multiplier: l.multiplier,
    lockHash: l.lock_hash,
    sealSig: l.seal_sig,
    sealedAt: l.sealed_at,
  };
}

function myScore(s: ScoreRow): MyScore {
  return {
    correct: s.correct,
    houseCorrect: s.house_correct,
    vsHouse: (s.vs_house > 0 ? 1 : s.vs_house < 0 ? -1 : 0) as 1 | 0 | -1,
    perfect: s.perfect === 1,
    streakDays: s.streak_days,
    points: s.points,
  };
}

export async function classView(DB: D1Database, cls: ClassRow, now: number, wallet: string | null): Promise<ClassView> {
  const status = classStatus(cls, now);
  const settled = status === 'settled';
  const cards = status === 'skipped' ? [] : await getCards(DB, cls.id);
  const lockers = await DB.prepare(`SELECT COUNT(*) AS n FROM locks WHERE class_id = ?1`).bind(cls.id).first<{ n: number }>();
  let me: ClassView['me'] = null;
  if (wallet) {
    const lock = await DB.prepare(
      `SELECT calls, locked_at, multiplier, lock_hash, seal_sig, sealed_at FROM locks WHERE class_id = ?1 AND wallet = ?2`,
    )
      .bind(cls.id, wallet)
      .first<LockRow>();
    const score = settled
      ? await DB.prepare(
          `SELECT correct, house_correct, vs_house, perfect, streak_days, points FROM scores WHERE class_id = ?1 AND wallet = ?2`,
        )
          .bind(cls.id, wallet)
          .first<ScoreRow>()
      : null;
    me = { lock: lock ? myLock(lock) : null, score: score ? myScore(score) : null };
  }
  const houseCorrect = settled
    ? cards.filter((c) => c.outcome && c.outcome !== 'V' && c.outcome === c.house_call).length
    : null;
  return {
    id: cls.id,
    status,
    preseason: isPreseason(cls.id),
    opensAt: cls.opens_at,
    locksAt: cls.locks_at,
    settlesAt: cls.settles_at,
    now,
    slateHash: cls.slate_hash ?? '',
    slate: cls.slate_hash ? slateTag(cls.slate_hash) : '',
    multiplier: status === 'open' ? multiplierAt(now, cls.opens_at) : 1,
    cards: cards.map((c) => cardView(c, settled)),
    houseCorrect,
    lockers: lockers?.n ?? 0,
    chain: {
      program: LEDGER_PROGRAM_ID,
      cluster: LEDGER_CLUSTER,
      classAccount: cls.slate_hash ? await classAddress(cls.id) : null,
      opened: cls.chain_opened === 1,
      settled: cls.chain_settled === 1,
      openSig: cls.open_sig,
      settleSig: cls.settle_sig,
    },
    me,
  };
}

export type PracticeRow = ResultColumns & {
  mint: string;
  pool: string;
  symbol: string | null;
  name: string | null;
  image_url: string | null;
  graduated_at: number;
  dex: string | null;
  house_call: Call;
  evidence: string;
};

export function practiceCard(r: PracticeRow): PracticeCard | null {
  const result = cardResult(r);
  if (!result) return null;
  return {
    mint: r.mint,
    pool: r.pool,
    symbol: r.symbol,
    name: r.name,
    imageUrl: r.image_url,
    house: r.house_call,
    evidence: parseJson<Evidence>(r.evidence) ?? EMPTY_EVIDENCE(r.graduated_at, r.dex),
    result,
  };
}
