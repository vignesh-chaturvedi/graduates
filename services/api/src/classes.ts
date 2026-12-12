// The class engine: build each slate 15 minutes before T0, open the class at T0 with frozen
// evidence, settle it 24 hours later from CoinGecko data and score every lock. Practice cards
// settle the same way, with the first-hour snapshot as T0.

import { CgError, type CoinGecko } from './coingecko';
import * as db from './db';
import type { Env } from './env';
import { num, parsePoolList, parseTokenInfo, unique, type Pool, type TokenInfo } from './parse';
import { evaluateWindow, fetchCandles, fetchRemovals, usesLiquidityEvents, type Removal, type WindowResult } from './settle';
import {
  HOUSE_THRESHOLD,
  RULES_VERSION,
  SLATE_LEAD_SEC,
  SLATE_MIN_AGE_SEC,
  SLATE_REUSE_SEC,
  SLATE_TIERS,
  classOpenAt,
  houseCall,
  locksAt,
  opensAt,
  pickSlate,
  scoreCalls,
  settlesAt,
  slateHash,
  streakEndingOn,
  utcDay,
  type Call,
  type Evidence,
  type Outcome,
  type PoolFigures,
} from './shared';

/** Wait this long after T0 + 24 h so the last candles have landed. */
export const SETTLE_DELAY_SEC = 180;
/** Retry missing prices for 2 hours, then the card is void. */
export const SETTLE_GIVE_UP_SEC = 2 * 3600;
const SETTLE_RETRY_SEC = 300;
/** If CoinGecko is down at T0, retry every minute for 30 minutes, then open with what there is. */
const OPEN_GIVE_UP_SEC = 30 * 60;
const OPEN_RETRY_SEC = 60;
/** A slate missed by more than an hour is skipped rather than opened late. */
const LATE_SLATE_SEC = 3600;
/** Token Info calls while building a slate. */
const SLATE_INFO_PER_TIER = 12;
const SLATE_INFO_MAX = 16;
/** Practice: cards settle in small batches, and only the last 72 hours are kept in play. */
export const PRACTICE_BATCH = 6;
export const PRACTICE_WINDOW_SEC = 72 * 3600;
const PRACTICE_RETRY_SEC = 600;
/**
 * A card is due once its snapshot is 24 hours old and is settled, or void, within SETTLE_GIVE_UP_SEC of that,
 * so while the Recorder runs every unsettled card sits in the newest few hours of the window. A recent scan
 * reads only those hours (an hour of slack included); a full scan reads the whole window and catches cards an
 * outage or the credit cap left behind.
 */
const PRACTICE_RECENT_SEC = SETTLE_GIVE_UP_SEC + 3600;
/** The Recorder looks for due practice cards this often, and reads the whole window this often. */
export const PRACTICE_EVERY_MS = 5 * 60_000;
export const PRACTICE_FULL_EVERY_MS = 60 * 60_000;

export type JobSummary = { job: string } & Record<string, unknown>;

export type PracticeScope = 'recent' | 'full';

export type PracticeSchedule = {
  /** When the last scan of either kind started, in ms. */
  lastRunMs: number;
  /** When the last full scan started, in ms. */
  lastFullMs: number;
  /** The kind of the last scan, when it came back with a full batch and may have left more. */
  more: PracticeScope | null;
};

/**
 * Which practice scan a Recorder tick runs, if any. A scan reads thousands of rows when the whole window
 * holds nothing due, so it runs every few minutes rather than on every tick; one that filled its batch
 * runs again on the next tick, so a backlog still drains quickly.
 */
export function practiceScanDue(s: PracticeSchedule, nowMs: number): PracticeScope | null {
  if (s.more === 'full' || nowMs - s.lastFullMs >= PRACTICE_FULL_EVERY_MS) return 'full';
  if (s.more === 'recent' || nowMs - s.lastRunMs >= PRACTICE_EVERY_MS) return 'recent';
  return null;
}

/** The first-hour snapshot times, inclusive, that a practice scan reads. */
export function practiceWindow(now: number, scope: PracticeScope): { from: number; to: number } {
  const to = now - 86400 - SETTLE_DELAY_SEC;
  const oldest = now - PRACTICE_WINDOW_SEC;
  return { from: scope === 'full' ? oldest : Math.max(oldest, to - PRACTICE_RECENT_SEC), to };
}

export type ClassRow = {
  id: number;
  opens_at: number;
  locks_at: number;
  settles_at: number;
  status: 'scheduled' | 'open' | 'settled' | 'skipped';
  slate_hash: string | null;
  house_threshold: number;
  tier: number | null;
  candidates: number | null;
  built_at: number;
  opened_at: number | null;
  settled_at: number | null;
  attempts: number;
  next_attempt_at: number | null;
  note: string | null;
  open_sig: string | null;
  settle_sig: string | null;
  /** 1 once open_class matches the slate, -1 on a mismatch. */
  chain_opened: number;
  /** 1 once settle_class matches the outcomes, -1 on a mismatch. */
  chain_settled: number;
  chain_error: string | null;
  chain_attempt_at: number | null;
};

export type CardRow = {
  class_id: number;
  position: number;
  mint: string;
  pool: string;
  dex: string | null;
  symbol: string | null;
  name: string | null;
  image_url: string | null;
  graduated_at: number;
  gt_score: number | null;
  house_call: Call;
  evidence: string | null;
  p0: number | null;
  liq0: number | null;
  p_end: number | null;
  liq_end: number | null;
  removed_usd: number | null;
  outcome: Outcome | null;
  reason: string | null;
  moon: number | null;
  min_ratio: number | null;
  end_ratio: number | null;
  removed_ratio: number | null;
  path: string | null;
};

export type SnapshotRow = {
  mint: string;
  taken_at: number;
  pool: string | null;
  price_usd: number | null;
  liquidity_usd: number | null;
  fdv_usd: number | null;
  gt_score: number | null;
  gt_details: string | null;
  holders: number | null;
  top10_pct: number | null;
  dev_pct: number | null;
  mint_auth: string | null;
  freeze_auth: string | null;
  is_honeypot: string | null;
  buys_h1: number | null;
  sells_h1: number | null;
  buyers_h1: number | null;
  sellers_h1: number | null;
  unique_h1: number | null;
  volume_h1: number | null;
};

const SNAPSHOT_COLUMNS = `s.mint, s.taken_at, s.pool, s.price_usd, s.liquidity_usd, s.fdv_usd, s.gt_score, s.gt_details,
  s.holders, s.top10_pct, s.dev_pct, s.mint_auth, s.freeze_auth, s.is_honeypot,
  s.buys_h1, s.sells_h1, s.buyers_h1, s.sellers_h1, s.unique_h1, s.volume_h1`;

const round2 = (x: number): number => Math.round(x * 100) / 100;
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// CoinGecko reads

export async function fetchPools(cg: CoinGecko, addresses: string[]): Promise<Map<string, Pool>> {
  const out = new Map<string, Pool>();
  const list = unique(addresses);
  for (let i = 0; i < list.length; i += 50) {
    const chunk = list.slice(i, i + 50);
    const json = await cg.get('pools_multi', `/onchain/networks/solana/pools/multi/${chunk.join(',')}`);
    for (const p of parsePoolList(json)) out.set(p.address, p);
  }
  return out;
}

export async function fetchTokenInfo(cg: CoinGecko, mint: string): Promise<{ info: TokenInfo; raw: unknown }> {
  const json = (await cg.get('token_info', `/onchain/networks/solana/tokens/${mint}/info`)) as {
    data?: { attributes?: unknown };
  };
  const raw = json?.data?.attributes;
  return { info: parseTokenInfo(raw), raw };
}

/**
 * Top-10 holders with unrealized PnL (Analyst plan, beta). Holders labelled LP are the pool itself
 * and are left out. Tolerant of shape changes.
 */
export function parseTopHolders(json: unknown): Evidence['topHolders'] {
  const data = (json as { data?: { attributes?: { holders?: unknown } } })?.data;
  const holders = data?.attributes?.holders;
  if (!Array.isArray(holders)) return null;
  const pnl: number[] = [];
  let count = 0;
  let share = 0;
  let shareSeen = false;
  for (const h of holders) {
    if (typeof h !== 'object' || h === null) continue;
    const r = h as Record<string, unknown>;
    if (typeof r.label === 'string' && r.label.toUpperCase() === 'LP') continue;
    count += 1;
    const pct = num(r.percentage);
    if (pct !== null) {
      share += pct;
      shareSeen = true;
    }
    const v = num(r.unrealized_pnl_percentage) ?? num(r.unrealized_pnl_percent);
    if (v !== null) pnl.push(v);
  }
  if (count === 0) return null;
  return {
    count,
    sharePct: shareSeen ? round2(share) : null,
    inProfit: pnl.length > 0 ? pnl.filter((x) => x > 0).length : null,
    avgUnrealizedPnlPct: pnl.length > 0 ? round2(pnl.reduce((a, b) => a + b, 0) / pnl.length) : null,
  };
}

export async function fetchTopHolders(cg: CoinGecko, mint: string): Promise<Evidence['topHolders']> {
  const json = await cg.get('top_holders', `/onchain/networks/solana/tokens/${mint}/top_holders`, {
    holders: '10',
    include_pnl_details: 'true',
  });
  return parseTopHolders(json);
}

// Evidence

export function figuresFromPool(pool: Pool | null, at: number): PoolFigures | null {
  if (!pool) return null;
  return {
    at,
    priceUsd: pool.priceUsd,
    liquidityUsd: pool.liquidityUsd,
    fdvUsd: pool.fdvUsd,
    buysH1: pool.h1.buys,
    sellsH1: pool.h1.sells,
    buyersH1: pool.h1.buyers,
    sellersH1: pool.h1.sellers,
    uniqueTradersH1: pool.h1.unique,
    volumeH1Usd: pool.volumeH1,
  };
}

export function figuresFromSnapshot(s: SnapshotRow | null): PoolFigures | null {
  if (!s) return null;
  return {
    at: s.taken_at,
    priceUsd: s.price_usd,
    liquidityUsd: s.liquidity_usd,
    fdvUsd: s.fdv_usd,
    buysH1: s.buys_h1,
    sellsH1: s.sells_h1,
    buyersH1: s.buyers_h1,
    sellersH1: s.sellers_h1,
    uniqueTradersH1: s.unique_h1,
    volumeH1Usd: s.volume_h1,
  };
}

function parseDetails(json: string | null): Record<string, number | null> | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    return typeof v === 'object' && v !== null ? (v as Record<string, number | null>) : null;
  } catch {
    return null;
  }
}

export function buildEvidence(a: {
  takenAt: number;
  graduatedAt: number;
  dex: string | null;
  /** Token Info at the freeze; null for practice, whose evidence comes from the first-hour snapshot. */
  info: TokenInfo | null;
  snap: SnapshotRow | null;
  atFreeze: PoolFigures | null;
  topHolders: Evidence['topHolders'];
  gtVerified: boolean | null;
}): Evidence {
  const s = a.snap;
  const firstHour = figuresFromSnapshot(s);
  const p1 = firstHour?.priceUsd ?? null;
  const pf = a.atFreeze?.priceUsd ?? null;
  return {
    v: 1,
    takenAt: a.takenAt,
    gtScore: a.info?.gtScore ?? s?.gt_score ?? null,
    gtDetails: a.info?.gtDetails ?? parseDetails(s?.gt_details ?? null),
    gtVerified: a.info?.gtVerified ?? a.gtVerified,
    holders: a.info?.holders ?? s?.holders ?? null,
    top10Pct: a.info?.top10Pct ?? s?.top10_pct ?? null,
    devPct: a.info?.devPct ?? s?.dev_pct ?? null,
    mintAuthority: a.info?.mintAuth ?? s?.mint_auth ?? null,
    freezeAuthority: a.info?.freezeAuth ?? s?.freeze_auth ?? null,
    isHoneypot: a.info?.isHoneypot ?? s?.is_honeypot ?? null,
    dex: a.dex,
    graduatedAt: a.graduatedAt,
    firstHour,
    atFreeze: a.atFreeze,
    priceSinceFirstHourPct: p1 && pf ? round2((pf / p1 - 1) * 100) : null,
    topHolders: a.topHolders,
  };
}

async function firstHourSnapshots(DB: D1Database, mints: string[]): Promise<Map<string, SnapshotRow>> {
  if (mints.length === 0) return new Map();
  const marks = mints.map((_, i) => `?${i + 1}`).join(',');
  const { results } = await DB.prepare(`SELECT ${SNAPSHOT_COLUMNS} FROM snapshots s WHERE s.kind = 'grad1h' AND s.mint IN (${marks})`)
    .bind(...mints)
    .all<SnapshotRow>();
  return new Map(results.map((r) => [r.mint, r]));
}

// Scheduling

export async function getClass(DB: D1Database, id: number): Promise<ClassRow | null> {
  return DB.prepare(`SELECT * FROM classes WHERE id = ?1`).bind(id).first<ClassRow>();
}

export async function getCards(DB: D1Database, id: number): Promise<CardRow[]> {
  const { results } = await DB.prepare(`SELECT * FROM class_cards WHERE class_id = ?1 ORDER BY position`).bind(id).all<CardRow>();
  return results;
}

/** Open, settle or build a slate when one is due. Returns null when nothing was due. */
export async function majorClassJob(env: Env, cg: CoinGecko, now: number): Promise<JobSummary | null> {
  const DB = env.DB;
  const toOpen = await DB.prepare(
    `SELECT id FROM classes WHERE status = 'scheduled' AND opens_at <= ?1
       AND (next_attempt_at IS NULL OR next_attempt_at <= ?1) ORDER BY id LIMIT 1`,
  )
    .bind(now)
    .first<{ id: number }>();
  if (toOpen) return openClass(env, cg, toOpen.id, now);

  const toSettle = await DB.prepare(
    `SELECT id FROM classes WHERE status = 'open' AND settles_at + ?2 <= ?1
       AND (next_attempt_at IS NULL OR next_attempt_at <= ?1) ORDER BY id LIMIT 1`,
  )
    .bind(now, SETTLE_DELAY_SEC)
    .first<{ id: number }>();
  if (toSettle) return settleClass(env, cg, toSettle.id, now);

  const current = classOpenAt(now);
  for (const id of [current, current + 1]) {
    if (id < 1 || now < opensAt(id) - SLATE_LEAD_SEC) continue;
    if (await DB.prepare(`SELECT 1 AS x FROM classes WHERE id = ?1`).bind(id).first()) continue;
    if (now > opensAt(id) + LATE_SLATE_SEC) {
      await insertSkipped(DB, id, now, 'missed: the slate was not built in time');
      return { job: 'slate', id, skipped: 'missed' };
    }
    return buildSlate(env, cg, id, now, false);
  }
  return null;
}

function insertSkipped(DB: D1Database, id: number, now: number, note: string) {
  return DB.prepare(
    `INSERT OR IGNORE INTO classes (id, opens_at, locks_at, settles_at, status, house_threshold, rules_version, built_at, note)
     VALUES (?1, ?2, ?3, ?4, 'skipped', ?5, ?6, ?7, ?8)`,
  )
    .bind(id, opensAt(id), locksAt(id), settlesAt(id), HOUSE_THRESHOLD, RULES_VERSION, now, note)
    .run();
}

// Slate

type SlateRow = {
  mint: string;
  pool: string;
  dex: string | null;
  symbol: string | null;
  name: string | null;
  image_url: string | null;
  graduated_at: number;
  gt_score: number | null;
  grad1h_liq: number | null;
};

export type SlatePick = {
  mint: string;
  pool: string;
  symbol: string | null;
  name: string | null;
  gtScore: number | null;
  liquidityUsd: number;
  uniqueTradersH1: number | null;
  graduatedAt: number;
};

/**
 * Candidates graduated between 12 hours and 1 hour before T0 (24 hours in the last tier), with a
 * first-hour snapshot, not hidden or NSFW, unused for 7 days, and whose pool still has the liquidity
 * and traders of the tier. GT Scores come from fresh Token Info. With `dryRun` nothing is written.
 */
export async function buildSlate(
  env: Env,
  cg: CoinGecko,
  id: number,
  now: number,
  dryRun: boolean,
  t0Override?: number,
): Promise<JobSummary> {
  const DB = env.DB;
  const t0 = dryRun && t0Override ? t0Override : opensAt(id);
  const widest = SLATE_TIERS[SLATE_TIERS.length - 1]!.maxAgeSec;
  const { results: rows } = await DB.prepare(
    `SELECT g.mint, g.pool, g.dex, g.symbol, g.name, g.image_url, g.graduated_at, s.gt_score, s.liquidity_usd AS grad1h_liq
     FROM graduates g JOIN snapshots s ON s.mint = g.mint AND s.kind = 'grad1h'
     WHERE g.hidden = 0 AND COALESCE(g.is_nsfw, 0) = 0 AND g.pool IS NOT NULL
       AND g.graduated_at >= ?1 AND g.graduated_at <= ?2
       AND NOT EXISTS (
         SELECT 1 FROM class_cards cc JOIN classes c ON c.id = cc.class_id
         WHERE cc.mint = g.mint AND c.status != 'skipped' AND c.opens_at >= ?3 AND c.id != ?4)
     ORDER BY s.liquidity_usd DESC LIMIT 150`,
  )
    .bind(t0 - widest, t0 - SLATE_MIN_AGE_SEC, t0 - SLATE_REUSE_SEC, id)
    .all<SlateRow>();

  const pools = rows.length > 0 ? await fetchPools(cg, rows.map((r) => r.pool)) : new Map<string, Pool>();
  const infos = new Map<string, TokenInfo>();
  const hide: D1PreparedStatement[] = [];
  let infoCalls = 0;
  const tiers: { tier: number; passing: number; scored: number }[] = [];

  for (const tier of SLATE_TIERS) {
    const passing = rows
      .filter((r) => r.graduated_at >= t0 - tier.maxAgeSec)
      .map((r) => ({ r, pool: pools.get(r.pool) ?? null }))
      .filter(({ pool }) => {
        if (!pool) return false;
        const traders = pool.h1.unique ?? pool.h1.buyers ?? 0;
        return (pool.liquidityUsd ?? 0) >= tier.minLiquidityUsd && traders >= tier.minUniqueTradersH1;
      })
      .sort((a, b) => (b.pool?.liquidityUsd ?? 0) - (a.pool?.liquidityUsd ?? 0));
    if (passing.length < 5) {
      tiers.push({ tier: tier.tier, passing: passing.length, scored: 0 });
      continue;
    }
    for (const { r } of passing.slice(0, SLATE_INFO_PER_TIER)) {
      if (infos.has(r.mint) || infoCalls >= SLATE_INFO_MAX) continue;
      infoCalls += 1;
      const { info } = await fetchTokenInfo(cg, r.mint);
      infos.set(r.mint, info);
      if (info.isNsfw === true && !dryRun) hide.push(db.updateGraduateMeta(DB, r.mint, info, null));
    }
    const candidates = passing
      .filter(({ r }) => {
        const info = infos.get(r.mint);
        return info !== undefined && info.isNsfw !== true && info.gtScore !== null;
      })
      .map(({ r, pool }) => ({
        mint: r.mint,
        pool: r.pool,
        symbol: infos.get(r.mint)?.symbol ?? r.symbol,
        name: infos.get(r.mint)?.name ?? r.name,
        gtScore: infos.get(r.mint)?.gtScore ?? null,
        liquidityUsd: pool?.liquidityUsd ?? 0,
        uniqueTradersH1: pool?.h1.unique ?? null,
        graduatedAt: r.graduated_at,
        row: r,
      }));
    tiers.push({ tier: tier.tier, passing: passing.length, scored: candidates.length });
    const picks = pickSlate(candidates, id);
    if (!picks) continue;

    const hash = await slateHash(id, picks.map((p) => p.mint), t0);
    const summary: JobSummary = {
      job: 'slate',
      id,
      tier: tier.tier,
      candidates: candidates.length,
      slateHash: hash,
      tiers,
      picks: picks.map(({ row: _row, ...p }) => ({ ...p, house: houseCall(p.gtScore) })),
    };
    if (dryRun) return summary;
    const stmts: D1PreparedStatement[] = [
      DB.prepare(
        `INSERT INTO classes (id, opens_at, locks_at, settles_at, status, slate_hash, house_threshold, rules_version, tier, candidates, built_at)
         VALUES (?1, ?2, ?3, ?4, 'scheduled', ?5, ?6, ?7, ?8, ?9, ?10)`,
      ).bind(id, t0, locksAt(id), settlesAt(id), hash, HOUSE_THRESHOLD, RULES_VERSION, tier.tier, candidates.length, now),
      ...picks.map((p, position) =>
        DB.prepare(
          `INSERT INTO class_cards (class_id, position, mint, pool, dex, symbol, name, image_url, graduated_at, gt_score, house_call)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
        ).bind(
          id,
          position,
          p.mint,
          p.pool,
          pools.get(p.pool)?.dex ?? p.row.dex,
          p.symbol,
          p.name,
          p.row.image_url,
          p.graduatedAt,
          p.gtScore,
          houseCall(p.gtScore),
        ),
      ),
      ...hide,
    ];
    await DB.batch(stmts);
    return summary;
  }

  const note = `not enough candidates: ${tiers.map((t) => `tier ${t.tier} ${t.passing} passing, ${t.scored} scored`).join('; ')}`;
  if (!dryRun) {
    if (hide.length > 0) await DB.batch(hide);
    await insertSkipped(DB, id, now, note);
  }
  return { job: 'slate', id, skipped: note, rows: rows.length, tiers };
}

// Open

export async function openClass(env: Env, cg: CoinGecko, id: number, now: number): Promise<JobSummary> {
  const DB = env.DB;
  const cls = await getClass(DB, id);
  if (!cls || cls.status !== 'scheduled') return { job: 'open', id, skipped: 'not scheduled' };
  const cards = await getCards(DB, id);
  const giveUp = now >= cls.opens_at + OPEN_GIVE_UP_SEC;

  let pools: Map<string, Pool>;
  try {
    pools = await fetchPools(cg, cards.map((c) => c.pool));
  } catch (e) {
    if (!giveUp) return retryClass(DB, cls, now, OPEN_RETRY_SEC, 'open', e);
    pools = new Map();
  }
  const snaps = await firstHourSnapshots(DB, cards.map((c) => c.mint));
  const errors: string[] = [];
  let topHoldersAllowed = true;
  const stmts: D1PreparedStatement[] = [];

  for (const card of cards) {
    let info: TokenInfo | null = null;
    try {
      info = (await fetchTokenInfo(cg, card.mint)).info;
    } catch (e) {
      errors.push(`token info ${card.mint}: ${errText(e)}`);
    }
    let top: Evidence['topHolders'] = null;
    if (topHoldersAllowed) {
      try {
        top = await fetchTopHolders(cg, card.mint);
      } catch (e) {
        if (e instanceof CgError && (e.planRestricted || e.status === 401 || e.status === 403)) topHoldersAllowed = false;
        errors.push(`top holders ${card.mint}: ${errText(e)}`);
      }
    }
    const pool = pools.get(card.pool) ?? null;
    const gt = info?.gtScore ?? card.gt_score;
    const evidence = buildEvidence({
      takenAt: now,
      graduatedAt: card.graduated_at,
      dex: pool?.dex ?? card.dex,
      info,
      snap: snaps.get(card.mint) ?? null,
      atFreeze: figuresFromPool(pool, now),
      topHolders: top,
      gtVerified: info?.gtVerified ?? null,
    });
    stmts.push(
      DB.prepare(
        `UPDATE class_cards SET gt_score = ?3, house_call = ?4, evidence = ?5, p0 = ?6, liq0 = ?7,
           dex = COALESCE(?8, dex), symbol = COALESCE(?9, symbol), name = COALESCE(?10, name), image_url = COALESCE(?11, image_url)
         WHERE class_id = ?1 AND position = ?2`,
      ).bind(
        id,
        card.position,
        gt,
        houseCall(gt, cls.house_threshold),
        JSON.stringify(evidence),
        pool?.priceUsd ?? null,
        pool?.liquidityUsd ?? null,
        pool?.dex ?? null,
        info?.symbol ?? null,
        info?.name ?? null,
        info?.imageUrl ?? null,
      ),
    );
  }
  stmts.push(
    DB.prepare(
      `UPDATE classes SET status = 'open', opened_at = ?2, attempts = 0, next_attempt_at = NULL, note = ?3
       WHERE id = ?1 AND status = 'scheduled'`,
    ).bind(id, now, errors.length > 0 ? errors.join(' | ').slice(0, 1000) : null),
  );
  await DB.batch(stmts);
  return { job: 'open', id, pools: pools.size, errors: errors.length };
}

function retryClass(DB: D1Database, cls: ClassRow, now: number, after: number, job: string, e: unknown): Promise<JobSummary> {
  const error = errText(e);
  return DB.prepare(`UPDATE classes SET attempts = attempts + 1, next_attempt_at = ?2, note = ?3 WHERE id = ?1`)
    .bind(cls.id, now + after, `${job} retry: ${error}`)
    .run()
    .then(() => ({ job, id: cls.id, retry: true, error }));
}

// Settle

type CardOutcome = { result: WindowResult | null; complete: boolean; error: string | null };

export async function settleWindow(
  cg: CoinGecko,
  w: { pool: string; mint: string; dex: string | null; p0: number | null; liq0: number | null; t0: number; t1: number },
  poolNow: Pool | null,
): Promise<CardOutcome> {
  if (w.p0 === null || !(w.p0 > 0)) {
    const result = evaluateWindow({ ...w, candles: [], removals: null, poolNow: null });
    return { result, complete: true, error: null };
  }
  try {
    const candles = await fetchCandles(cg, w.pool, w.mint, w.t1);
    let removals: Removal[] | null = null;
    let error: string | null = null;
    if (usesLiquidityEvents(w.dex)) {
      try {
        removals = await fetchRemovals(cg, w.pool, w.t0, w.t1);
      } catch (e) {
        error = `liquidity events: ${errText(e)}`;
      }
    }
    const result = evaluateWindow({ ...w, candles, removals, poolNow });
    const complete = error === null && result.reason !== 'no_price';
    return { result, complete, error };
  } catch (e) {
    return { result: null, complete: false, error: errText(e) };
  }
}

/** For operators: the outcome so far of one graduate, from its first-hour snapshot (or `t0`) to `t1`. */
export async function settleWindowFor(DB: D1Database, cg: CoinGecko, mint: string, t0: number | undefined, t1: number) {
  const g = await DB.prepare(
    `SELECT g.mint, g.pool, g.dex, s.taken_at, s.price_usd, s.liquidity_usd
     FROM graduates g LEFT JOIN snapshots s ON s.mint = g.mint AND s.kind = 'grad1h' WHERE g.mint = ?1`,
  )
    .bind(mint)
    .first<{ mint: string; pool: string | null; dex: string | null; taken_at: number | null; price_usd: number | null; liquidity_usd: number | null }>();
  if (!g || !g.pool) return { error: 'unknown graduate, or it has no pool' };
  const start = t0 ?? g.taken_at;
  if (!start) return { error: 'no first-hour snapshot; pass t0' };
  const poolsNow = await fetchPools(cg, [g.pool]);
  let p0 = g.price_usd;
  if (t0 !== undefined && t0 !== g.taken_at) {
    const candles = await fetchCandles(cg, g.pool, g.mint, t1);
    p0 = candles.find((c) => c.t >= t0 - 300)?.close ?? null;
  }
  const w = { pool: g.pool, mint: g.mint, dex: g.dex, p0, liq0: g.liquidity_usd, t0: start, t1 };
  return { input: w, ...(await settleWindow(cg, w, poolsNow.get(g.pool) ?? null)) };
}

const VOID: WindowResult = {
  outcome: 'V',
  reason: 'no_price',
  moon: false,
  minRatio: null,
  endRatio: null,
  removedRatio: null,
  pEnd: null,
  liqEnd: null,
  removedUsd: null,
  path: null,
};

export async function settleClass(env: Env, cg: CoinGecko, id: number, now: number): Promise<JobSummary> {
  const DB = env.DB;
  const cls = await getClass(DB, id);
  if (!cls || cls.status !== 'open') return { job: 'settle', id, skipped: 'not open' };
  const cards = await getCards(DB, id);
  const giveUp = now >= cls.settles_at + SETTLE_GIVE_UP_SEC;

  let poolsNow: Map<string, Pool> = new Map();
  try {
    poolsNow = await fetchPools(cg, cards.map((c) => c.pool));
  } catch (e) {
    if (!giveUp) return retryClass(DB, cls, now, SETTLE_RETRY_SEC, 'settle', e);
  }
  const outcomes: CardOutcome[] = [];
  for (const c of cards) {
    outcomes.push(
      await settleWindow(
        cg,
        { pool: c.pool, mint: c.mint, dex: c.dex, p0: c.p0, liq0: c.liq0, t0: cls.opens_at, t1: cls.settles_at },
        poolsNow.get(c.pool) ?? null,
      ),
    );
  }
  const errors = outcomes.map((o, i) => (o.error ? `card ${i + 1}: ${o.error}` : null)).filter((x): x is string => x !== null);
  if (outcomes.some((o) => !o.complete) && !giveUp) {
    return retryClass(DB, cls, now, SETTLE_RETRY_SEC, 'settle', errors.join(' | ') || 'waiting for prices');
  }

  const results = outcomes.map((o) => o.result ?? VOID);
  const stmts: D1PreparedStatement[] = results.map((r, i) =>
    DB.prepare(
      `UPDATE class_cards SET p_end = ?3, liq_end = ?4, removed_usd = ?5, outcome = ?6, reason = ?7, moon = ?8,
         min_ratio = ?9, end_ratio = ?10, removed_ratio = ?11, path = ?12
       WHERE class_id = ?1 AND position = ?2`,
    ).bind(
      id,
      (cards[i] as CardRow).position,
      r.pEnd,
      r.liqEnd,
      r.removedUsd,
      r.outcome,
      r.reason,
      r.moon ? 1 : 0,
      r.minRatio,
      r.endRatio,
      r.removedRatio,
      r.path ? JSON.stringify(r.path) : null,
    ),
  );
  stmts.push(
    DB.prepare(
      `UPDATE classes SET status = 'settled', settled_at = ?2, attempts = 0, next_attempt_at = NULL, note = ?3 WHERE id = ?1`,
    ).bind(id, now, errors.length > 0 ? errors.join(' | ').slice(0, 1000) : null),
  );
  const scoreStmts = await scoreClass(
    DB,
    cls,
    cards.map((c) => c.house_call),
    results.map((r) => r.outcome),
    now,
  );
  await DB.batch(stmts);
  for (let i = 0; i < scoreStmts.length; i += 50) await DB.batch(scoreStmts.slice(i, i + 50));
  return { job: 'settle', id, outcomes: results.map((r) => r.outcome).join(''), scored: scoreStmts.length, errors: errors.length };
}

/** Scores every lock of a settled class. Streaks count UTC days with a lock, ending on the lock's day. */
export async function scoreClass(
  DB: D1Database,
  cls: ClassRow,
  house: Call[],
  outcomes: Outcome[],
  now: number,
): Promise<D1PreparedStatement[]> {
  const { results: locks } = await DB.prepare(
    `SELECT wallet, calls, multiplier, locked_at FROM locks WHERE class_id = ?1`,
  )
    .bind(cls.id)
    .all<{ wallet: string; calls: string; multiplier: number; locked_at: number }>();
  if (locks.length === 0) return [];
  const { results: dayRows } = await DB.prepare(
    `SELECT wallet, CAST(locked_at / 86400 AS INTEGER) AS d FROM locks
     WHERE wallet IN (SELECT wallet FROM locks WHERE class_id = ?1) AND locked_at >= ?2 AND locked_at <= ?3
     GROUP BY wallet, d`,
  )
    .bind(cls.id, cls.opens_at - 30 * 86400, cls.locks_at)
    .all<{ wallet: string; d: number }>();
  const days = new Map<string, number[]>();
  for (const r of dayRows) days.set(r.wallet, [...(days.get(r.wallet) ?? []), r.d]);

  return locks.map((l) => {
    const streak = streakEndingOn(utcDay(l.locked_at), days.get(l.wallet) ?? []);
    const s = scoreCalls(l.calls.split('') as Call[], outcomes, house, l.multiplier, streak);
    return DB.prepare(
      `INSERT OR REPLACE INTO scores (class_id, wallet, correct, house_correct, vs_house, perfect, multiplier, streak_days, points, scored_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    ).bind(cls.id, l.wallet, s.correct, s.houseCorrect, s.vsHouse, s.perfect ? 1 : 0, l.multiplier, streak, s.points, now);
  });
}

// Practice

type PracticeDueRow = SnapshotRow & {
  g_pool: string | null;
  dex: string | null;
  symbol: string | null;
  name: string | null;
  image_url: string | null;
  graduated_at: number;
  gt_verified: number | null;
  attempts: number | null;
};

/**
 * Settles practice cards whose first-hour snapshot is 24 hours old, reading the snapshots `practiceWindow`
 * gives for the scope. Returns null when none are due; `more` says the batch was full.
 */
export async function practiceJob(
  env: Env,
  cg: CoinGecko,
  now: number,
  scope: PracticeScope = 'full',
): Promise<(JobSummary & { more: boolean }) | null> {
  const DB = env.DB;
  const range = practiceWindow(now, scope);
  const { results: due } = await DB.prepare(
    `SELECT ${SNAPSHOT_COLUMNS}, g.pool AS g_pool, g.dex, g.symbol, g.name, g.image_url, g.graduated_at, g.gt_verified, p.attempts
     FROM snapshots s
     JOIN graduates g ON g.mint = s.mint
     LEFT JOIN practice_cards p ON p.mint = s.mint
     WHERE s.kind = 'grad1h' AND s.gt_score IS NOT NULL AND g.hidden = 0 AND COALESCE(s.pool, g.pool) IS NOT NULL
       AND s.taken_at <= ?1 AND s.taken_at >= ?2
       AND (p.mint IS NULL OR (p.settled_at IS NULL AND (p.next_attempt_at IS NULL OR p.next_attempt_at <= ?3)))
     ORDER BY s.taken_at ASC LIMIT ?4`,
  )
    .bind(range.to, range.from, now, PRACTICE_BATCH)
    .all<PracticeDueRow>();
  if (due.length === 0) return null;

  const poolOf = (r: PracticeDueRow) => (r.pool ?? r.g_pool) as string;
  const usable = due.filter((r) => r.pool ?? r.g_pool);
  let poolsNow = new Map<string, Pool>();
  try {
    poolsNow = await fetchPools(cg, usable.map(poolOf));
  } catch {
    // settle from candles alone; the reserve rule just has no end liquidity
  }
  const stmts: D1PreparedStatement[] = [];
  let settled = 0;
  let retrying = 0;
  for (const r of usable) {
    const t0 = r.taken_at;
    const t1 = t0 + 86400;
    const o = await settleWindow(
      cg,
      { pool: poolOf(r), mint: r.mint, dex: r.dex, p0: r.price_usd, liq0: r.liquidity_usd, t0, t1 },
      poolsNow.get(poolOf(r)) ?? null,
    );
    const done = o.complete || now >= t1 + SETTLE_GIVE_UP_SEC;
    const result = o.result ?? VOID;
    const evidence = buildEvidence({
      takenAt: t0,
      graduatedAt: r.graduated_at,
      dex: r.dex,
      info: null,
      snap: r,
      atFreeze: figuresFromSnapshot(r),
      topHolders: null,
      gtVerified: r.gt_verified === null ? null : r.gt_verified === 1,
    });
    stmts.push(
      DB.prepare(
        `INSERT INTO practice_cards (mint, pool, dex, symbol, name, image_url, graduated_at, start_at, gt_score, house_call, evidence,
           p0, liq0, p_end, liq_end, removed_usd, outcome, reason, moon, min_ratio, end_ratio, removed_ratio, path,
           attempts, next_attempt_at, settled_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, 1, ?24, ?25)
         ON CONFLICT(mint) DO UPDATE SET
           p_end = excluded.p_end, liq_end = excluded.liq_end, removed_usd = excluded.removed_usd, outcome = excluded.outcome,
           reason = excluded.reason, moon = excluded.moon, min_ratio = excluded.min_ratio, end_ratio = excluded.end_ratio,
           removed_ratio = excluded.removed_ratio, path = excluded.path, attempts = practice_cards.attempts + 1,
           next_attempt_at = excluded.next_attempt_at, settled_at = excluded.settled_at`,
      ).bind(
        r.mint,
        poolOf(r),
        r.dex,
        r.symbol,
        r.name,
        r.image_url,
        r.graduated_at,
        t0,
        r.gt_score,
        houseCall(r.gt_score),
        JSON.stringify(evidence),
        r.price_usd,
        r.liquidity_usd,
        done ? result.pEnd : null,
        done ? result.liqEnd : null,
        done ? result.removedUsd : null,
        done ? result.outcome : null,
        done ? result.reason : null,
        done ? (result.moon ? 1 : 0) : null,
        done ? result.minRatio : null,
        done ? result.endRatio : null,
        done ? result.removedRatio : null,
        done && result.path ? JSON.stringify(result.path) : null,
        done ? null : now + PRACTICE_RETRY_SEC,
        done ? now : null,
      ),
    );
    if (done) settled += 1;
    else retrying += 1;
  }
  if (stmts.length > 0) await DB.batch(stmts);
  return { job: 'practice', scope, due: due.length, settled, retrying, more: due.length >= PRACTICE_BATCH };
}
