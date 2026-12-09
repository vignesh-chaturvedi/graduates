import { CgError, type CoinGecko } from './coingecko';
import * as db from './db';
import {
  isQuoteMint,
  isViableAtFirstHour,
  parsePoolList,
  parseTokenInfo,
  parseTokenList,
  unique,
  type Pool,
} from './parse';

/** DEXes that launchpad tokens graduate into on Solana (GeckoTerminal dex ids). */
export const DESTINATION_DEXES = ['pumpswap', 'meteora-damm-v2', 'raydium', 'meteora'];

/** Graduates looked at per run (one pools/multi call holds up to 50). Runs happen about every 3 minutes. */
export const SNAPSHOT_BATCH = 50;
/** Token Info calls per run, to stay well inside per-invocation subrequest limits. */
export const TOKEN_INFO_PER_RUN = 20;
const NO_INFO = parseTokenInfo(undefined);

const tokensPath = (mints: string[]) => `/onchain/networks/solana/tokens/multi/${mints.join(',')}`;
const poolsPath = (pools: string[]) => `/onchain/networks/solana/pools/multi/${pools.join(',')}`;

export type ReconcileResult = { source: 'megafilter' | 'new_pools'; candidates: number; added: number };

/**
 * Safety net for the stream: list the newest pools on graduation DEXes, then confirm
 * graduation from each base token's launchpad details. Catches anything the socket missed.
 */
export async function reconcile(DB: D1Database, cg: CoinGecko, now: number): Promise<ReconcileResult> {
  let source: ReconcileResult['source'] = 'megafilter';
  let pools: Pool[];
  try {
    pools = parsePoolList(
      await cg.get('megafilter', '/onchain/pools/megafilter', {
        networks: 'solana',
        dexes: DESTINATION_DEXES.join(','),
        sort: 'pool_created_at_desc',
        pool_created_hour_max: '1',
        page: '1',
      }),
    );
  } catch (e) {
    if (!(e instanceof CgError) || !e.planRestricted) throw e;
    source = 'new_pools';
    pools = parsePoolList(await cg.get('new_pools', '/onchain/networks/solana/new_pools', { page: '1' })).filter(
      (p) => p.dex !== null && DESTINATION_DEXES.includes(p.dex),
    );
  }

  const recent = pools.filter(
    (p) => p.baseMint !== null && !isQuoteMint(p.baseMint) && (p.createdAt ?? 0) >= now - 2 * 3600,
  );
  const mints = unique(recent.map((p) => p.baseMint as string));
  if (mints.length === 0) return { source, candidates: 0, added: 0 };

  const known = await db.knownMints(DB, mints);
  const fresh = mints.filter((m) => !known.has(m)).slice(0, 50);
  if (fresh.length === 0) return { source, candidates: 0, added: 0 };

  const stmts: D1PreparedStatement[] = [];
  for (const t of parseTokenList(await cg.get('tokens_multi', tokensPath(fresh)))) {
    const lp = t.launchpad;
    if (!lp?.completed) continue;
    const graduatedAt = lp.completedAt ?? now;
    if (graduatedAt < now - 6 * 3600) continue; // an old token with a new pool, not a fresh graduate
    const pool = lp.destinationPool ?? recent.find((p) => p.baseMint === t.mint)?.address ?? null;
    stmts.push(
      db.upsertGraduate(
        DB,
        { mint: t.mint, symbol: t.symbol, name: t.name, pool, fromPool: null, graduatedAt },
        'poll',
        now,
      ),
    );
  }
  if (stmts.length > 0) await DB.batch(stmts);
  return { source, candidates: fresh.length, added: stmts.length };
}

export type SnapshotResult = { due: number; taken: number; thin: number; deferred: number; waitingForPool: number };

/**
 * First-hour evidence: one hour after graduation, record the pool's price, liquidity and
 * first-hour flow for every graduate, and Token Info (GT Score, holders, developer holding,
 * authorities) for those still alive enough to become class candidates. These values change
 * over time and cannot be fetched for the past, so they are taken live.
 */
export async function snapshotFirstHour(DB: D1Database, cg: CoinGecko, now: number): Promise<SnapshotResult> {
  const due = await db.dueForFirstHour(DB, now, SNAPSHOT_BATCH);
  if (due.length === 0) return { due: 0, taken: 0, thin: 0, deferred: 0, waitingForPool: 0 };

  const stmts: D1PreparedStatement[] = [];
  const missing = due.filter((r) => !r.pool).map((r) => r.mint);
  if (missing.length > 0) {
    for (const t of parseTokenList(await cg.get('tokens_multi', tokensPath(missing)))) {
      const pool = t.launchpad?.destinationPool;
      const row = due.find((r) => r.mint === t.mint);
      if (pool && row) {
        row.pool = pool;
        stmts.push(db.setPool(DB, t.mint, pool));
      }
    }
  }

  const ready = due.filter((r) => r.pool);
  const poolList = unique(ready.map((r) => r.pool as string));
  const rawPools = poolList.length > 0 ? await cg.get('pools_multi', poolsPath(poolList)) : { data: [] };
  const pools = new Map(parsePoolList(rawPools).map((p) => [p.address, p]));
  const rawPoolItems = new Map<string, unknown>();
  const items = (rawPools as { data?: unknown[] }).data ?? [];
  for (const item of items) {
    const addr = (item as { attributes?: { address?: string } })?.attributes?.address;
    if (addr) rawPoolItems.set(addr, (item as { attributes?: unknown }).attributes);
  }

  let taken = 0;
  let thin = 0;
  let deferred = 0;
  for (const r of ready) {
    const pool = pools.get(r.pool as string) ?? null;
    const rawPool = rawPoolItems.get(r.pool as string);
    if (!isViableAtFirstHour(pool)) {
      stmts.push(db.insertSnapshot(DB, r.mint, 'grad1h_thin', now, r.pool, NO_INFO, pool, undefined, rawPool));
      thin += 1;
      continue;
    }
    if (taken >= TOKEN_INFO_PER_RUN) {
      deferred += 1;
      continue;
    }
    const json = (await cg.get('token_info', `/onchain/networks/solana/tokens/${r.mint}/info`)) as {
      data?: { attributes?: unknown };
    };
    const attrs = json?.data?.attributes;
    const info = parseTokenInfo(attrs);
    stmts.push(db.insertSnapshot(DB, r.mint, 'grad1h', now, r.pool, info, pool, attrs, rawPool));
    stmts.push(db.updateGraduateMeta(DB, r.mint, info, pool?.dex ?? null));
    taken += 1;
  }
  if (stmts.length > 0) await DB.batch(stmts);
  return { due: due.length, taken, thin, deferred, waitingForPool: due.length - ready.length };
}
