// Response types of the Graduates API. The app reads only these; the Worker builds them.

import type { PushChannel } from './push';
import type { Call, Outcome, OutcomeReason } from './rules';

/** CoinGecko evidence frozen for everyone: at T0 for a class, at the first-hour snapshot for practice. */
export type Evidence = {
  v: 1;
  takenAt: number;
  gtScore: number | null;
  gtDetails: Record<string, number | null> | null;
  gtVerified: boolean | null;
  holders: number | null;
  top10Pct: number | null;
  devPct: number | null;
  /** CoinGecko reports "no" when the authority is renounced. */
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isHoneypot: string | null;
  dex: string | null;
  graduatedAt: number;
  /** The pool one hour after graduation. */
  firstHour: PoolFigures | null;
  /** The pool when the evidence was frozen. */
  atFreeze: PoolFigures | null;
  /** Price change from the first-hour snapshot to the freeze, in percent. */
  priceSinceFirstHourPct: number | null;
  /** Top-10 holders other than the pool: their combined share and unrealized gains, when CoinGecko returns them. */
  topHolders: { count: number; sharePct: number | null; inProfit: number | null; avgUnrealizedPnlPct: number | null } | null;
};

export type PoolFigures = {
  at: number;
  priceUsd: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  buysH1: number | null;
  sellsH1: number | null;
  buyersH1: number | null;
  sellersH1: number | null;
  uniqueTradersH1: number | null;
  volumeH1Usd: number | null;
};

/** The 24-hour path for the reveal: prices as a ratio of the T0 price, every `stepSec`. */
export type PricePath = {
  stepSec: number;
  ratios: number[];
  /** Liquidity removals: seconds after T0 and USD value. */
  removals: [number, number][];
};

export type CardResult = {
  outcome: Outcome;
  reason: OutcomeReason;
  moon: boolean;
  p0: number | null;
  pEnd: number | null;
  minRatio: number | null;
  endRatio: number | null;
  removedRatio: number | null;
  path: PricePath | null;
};

export type CardView = {
  position: number;
  mint: string;
  pool: string;
  symbol: string | null;
  name: string | null;
  imageUrl: string | null;
  house: Call;
  evidence: Evidence;
  /** Present once the card is settled. */
  result: CardResult | null;
};

export type ClassStatus = 'open' | 'locked' | 'settled' | 'skipped';

export type MyLock = {
  calls: Call[];
  lockedAt: number;
  multiplier: number;
  lockHash: string;
  sealSig: string | null;
  /** When the seal landed (the program's clock), once the API has read it on chain. */
  sealedAt: number | null;
};

export type MyScore = {
  correct: number;
  houseCorrect: number;
  vsHouse: 1 | 0 | -1;
  perfect: boolean;
  streakDays: number;
  points: number;
};

export type ClassView = {
  id: number;
  status: ClassStatus;
  preseason: boolean;
  opensAt: number;
  locksAt: number;
  settlesAt: number;
  now: number;
  slateHash: string;
  /** The 16-character slate tag that goes into lock messages. */
  slate: string;
  /** The multiplier a lock would earn right now (1 once calls are locked). */
  multiplier: number;
  cards: CardView[];
  houseCorrect: number | null;
  lockers: number;
  chain: {
    program: string;
    cluster: string;
    classAccount: string | null;
    /** The class account matches the slate (open_class landed). */
    opened: boolean;
    /** The outcomes on chain match D1 (settle_class landed). */
    settled: boolean;
    openSig: string | null;
    settleSig: string | null;
  };
  me: { lock: MyLock | null; score: MyScore | null } | null;
};

export type CurrentClassResponse = { class: ClassView | null; next: { id: number; opensAt: number } };

export type PracticeCard = {
  mint: string;
  pool: string;
  symbol: string | null;
  name: string | null;
  imageUrl: string | null;
  house: Call;
  evidence: Evidence;
  result: CardResult;
};

export type PracticeResponse = { cards: PracticeCard[]; available: number };

export type NonceResponse = { nonce: string; issuedAt: string; expiresAt: number };

export type SessionResponse = { token: string; wallet: string; expiresAt: number };

export type LockResponse = { lock: MyLock };

export type ApiError = { error: string; code: string };

/** A player's push settings. Quiet hours are minutes after local midnight in `timeZone`. */
export type PushSettings = {
  /** The server holds a push token for this wallet. */
  enabled: boolean;
  channels: PushChannel[];
  quietFrom: number;
  quietTo: number;
  timeZone: string | null;
};

export type PushRegisterBody = {
  token: string;
  channels?: PushChannel[];
  quietFrom?: number;
  quietTo?: number;
  timeZone?: string;
  tzOffsetMin?: number;
};

export type PushTestResponse = { sent: boolean; url: string; error?: string };

export type League = 'global' | 'seeker';
export type BoardPeriod = 'class' | 'week' | 'all';

export type BoardRow = {
  rank: number;
  wallet: string;
  /** The player's .skr name, when they have one. */
  name: string | null;
  /** Holds a verified Seeker Genesis Token. */
  seeker: boolean;
  points: number;
  /** Settled classes the row counts. */
  classes: number;
  correct: number;
  beatHouse: number;
  perfects: number;
};

export type LeaderboardResponse = {
  league: League;
  period: BoardPeriod;
  season: number;
  /** The class ranked (period class). */
  classId: number | null;
  classStatus: ClassStatus | null;
  /** When that class settles, for a board still waiting on results. */
  settlesAt: number | null;
  /** Monday 00:00 UTC to the next Monday (period week). */
  weekStart: number | null;
  weekEnd: number | null;
  /** Settled classes counted. */
  classesCounted: number;
  /** Players ranked; `rows` holds the top of the board. */
  players: number;
  rows: BoardRow[];
  /** The signed-in player's own row, when they are on this board. */
  me: BoardRow | null;
  /** The class id or week start to page to. */
  prev: number | null;
  next: number | null;
};

/**
 * A player's Seeker league standing: `verified` while their wallet holds a Seeker Genesis Token,
 * `none` when it holds none, `moved` when the token went to another wallet that claimed it.
 */
export type SeekerStatus = {
  status: 'verified' | 'none' | 'moved' | 'unchecked';
  mint: string | null;
  /** The token's number in the Seeker Genesis Token group. */
  member: number | null;
  /** When this wallet's claim on the token started; classes locked after it count in the Seeker league. */
  verifiedAt: number | null;
  checkedAt: number | null;
  skrName: string | null;
};

