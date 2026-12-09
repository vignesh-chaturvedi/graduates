import type { GraduationEvent, Pool, TokenInfo } from './parse';

const bit = (v: boolean | null): number | null => (v === null ? null : v ? 1 : 0);

export function upsertGraduate(
  db: D1Database,
  e: GraduationEvent,
  via: 'stream' | 'poll',
  detectedAt: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO graduates (mint, symbol, name, pool, from_pool, graduated_at, detected_at, detected_via)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(mint) DO UPDATE SET
         symbol = COALESCE(graduates.symbol, excluded.symbol),
         name = COALESCE(graduates.name, excluded.name),
         pool = COALESCE(graduates.pool, excluded.pool),
         from_pool = COALESCE(graduates.from_pool, excluded.from_pool)`,
    )
    .bind(e.mint, e.symbol, e.name, e.pool, e.fromPool, e.graduatedAt, detectedAt, via);
}

export async function knownMints(db: D1Database, mints: string[]): Promise<Set<string>> {
  if (mints.length === 0) return new Set();
  const marks = mints.map((_, i) => `?${i + 1}`).join(',');
  const { results } = await db
    .prepare(`SELECT mint FROM graduates WHERE mint IN (${marks})`)
    .bind(...mints)
    .all<{ mint: string }>();
  return new Set(results.map((r) => r.mint));
}

export type DueRow = { mint: string; pool: string | null; graduated_at: number };

/** Graduates between 1 and 3 hours old that have no first-hour snapshot yet. */
export async function dueForFirstHour(db: D1Database, now: number, limit: number): Promise<DueRow[]> {
  const { results } = await db
    .prepare(
      `SELECT g.mint, g.pool, g.graduated_at FROM graduates g
       WHERE g.hidden = 0 AND g.graduated_at <= ?1 AND g.graduated_at >= ?2
         AND NOT EXISTS (SELECT 1 FROM snapshots s WHERE s.mint = g.mint AND s.kind IN ('grad1h', 'grad1h_thin'))
       ORDER BY g.graduated_at ASC LIMIT ?3`,
    )
    .bind(now - 3600, now - 3 * 3600, limit)
    .all<DueRow>();
  return results;
}

export function setPool(db: D1Database, mint: string, pool: string): D1PreparedStatement {
  return db.prepare(`UPDATE graduates SET pool = ?2 WHERE mint = ?1 AND pool IS NULL`).bind(mint, pool);
}

export function insertSnapshot(
  db: D1Database,
  mint: string,
  kind: string,
  takenAt: number,
  poolAddress: string | null,
  info: TokenInfo,
  pool: Pool | null,
  rawInfo: unknown,
  rawPool: unknown,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO snapshots (
         mint, kind, taken_at, pool, price_usd, liquidity_usd, fdv_usd, gt_score, gt_details,
         holders, top10_pct, dev_pct, mint_auth, freeze_auth, is_honeypot,
         buys_h1, sells_h1, buyers_h1, sellers_h1, unique_h1, volume_h1, price_change_h1, raw_info, raw_pool)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)`,
    )
    .bind(
      mint,
      kind,
      takenAt,
      poolAddress,
      pool?.priceUsd ?? null,
      pool?.liquidityUsd ?? null,
      pool?.fdvUsd ?? null,
      info.gtScore,
      info.gtDetails ? JSON.stringify(info.gtDetails) : null,
      info.holders,
      info.top10Pct,
      info.devPct,
      info.mintAuth,
      info.freezeAuth,
      info.isHoneypot,
      pool?.h1.buys ?? null,
      pool?.h1.sells ?? null,
      pool?.h1.buyers ?? null,
      pool?.h1.sellers ?? null,
      pool?.h1.unique ?? null,
      pool?.volumeH1 ?? null,
      pool?.priceChangeH1 ?? null,
      rawInfo === undefined ? null : JSON.stringify(rawInfo),
      rawPool === undefined ? null : JSON.stringify(rawPool),
    );
}

export function updateGraduateMeta(
  db: D1Database,
  mint: string,
  info: TokenInfo,
  dex: string | null,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE graduates SET
         symbol = COALESCE(?2, symbol), name = COALESCE(?3, name), dex = COALESCE(?4, dex),
         is_nsfw = COALESCE(?5, is_nsfw), gt_verified = COALESCE(?6, gt_verified),
         image_url = COALESCE(?7, image_url), hidden = CASE WHEN ?5 = 1 THEN 1 ELSE hidden END
       WHERE mint = ?1`,
    )
    .bind(mint, info.symbol, info.name, dex, bit(info.isNsfw), bit(info.gtVerified), info.imageUrl);
}

export function addUsage(
  db: D1Database,
  day: string,
  endpoint: string,
  calls: number,
  credits: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO usage (day, endpoint, calls, credits) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(day, endpoint) DO UPDATE SET
         calls = usage.calls + excluded.calls, credits = usage.credits + excluded.credits`,
    )
    .bind(day, endpoint, calls, credits);
}

export async function creditsOn(db: D1Database, day: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COALESCE(SUM(credits), 0) AS c FROM usage WHERE day = ?1`)
    .bind(day)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

export function log(db: D1Database, at: number, level: 'info' | 'warn' | 'error', message: string): D1PreparedStatement {
  return db
    .prepare(`INSERT INTO recorder_log (at, level, message) VALUES (?1, ?2, ?3)`)
    .bind(at, level, message.slice(0, 500));
}

export function pruneLog(db: D1Database, before: number): D1PreparedStatement {
  return db.prepare(`DELETE FROM recorder_log WHERE at < ?1`).bind(before);
}

export type Health = {
  graduates24h: number;
  viaStream24h: number;
  viaPoll24h: number;
  snapshots24h: number;
  lastGraduatedAt: number | null;
  creditsToday: number;
};

export async function health(db: D1Database, now: number, day: string): Promise<Health> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM graduates WHERE graduated_at >= ?1) AS graduates24h,
         (SELECT COUNT(*) FROM graduates WHERE graduated_at >= ?1 AND detected_via = 'stream') AS viaStream24h,
         (SELECT COUNT(*) FROM graduates WHERE graduated_at >= ?1 AND detected_via = 'poll') AS viaPoll24h,
         (SELECT COUNT(*) FROM snapshots WHERE taken_at >= ?1) AS snapshots24h,
         (SELECT MAX(graduated_at) FROM graduates) AS lastGraduatedAt,
         (SELECT COALESCE(SUM(credits), 0) FROM usage WHERE day = ?2) AS creditsToday`,
    )
    .bind(now - 86400, day)
    .first<Health>();
  return (
    row ?? {
      graduates24h: 0,
      viaStream24h: 0,
      viaPoll24h: 0,
      snapshots24h: 0,
      lastGraduatedAt: null,
      creditsToday: 0,
    }
  );
}
