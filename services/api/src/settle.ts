// Settlement inputs from CoinGecko: 5-minute candles for the price rule and the reveal's path,
// liquidity removals for the liquidity rule. The parsers are pure so they run under vitest.

import type { CoinGecko } from './coingecko';
import { isoToSec, num, str, type Pool } from './parse';
import { decideOutcome, LIQUIDITY_EVENT_DEXES, type OutcomeResult, type PricePath } from './shared';

export type Candle = { t: number; close: number };
export type Removal = { t: number; usd: number; tx: string | null };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** data.attributes.ohlcv_list: [timestamp, open, high, low, close, volume], newest first. Returned oldest first. */
export function parseOhlcv(json: unknown): Candle[] {
  if (!isObj(json) || !isObj(json.data) || !isObj(json.data.attributes)) return [];
  const list = json.data.attributes.ohlcv_list;
  if (!Array.isArray(list)) return [];
  const out: Candle[] = [];
  for (const row of list) {
    if (!Array.isArray(row)) continue;
    const t = num(row[0]);
    const close = num(row[4]);
    if (t !== null && close !== null && close > 0) out.push({ t, close });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function parseRemovals(json: unknown): { events: Removal[]; nextCursor: string | null } {
  if (!isObj(json) || !Array.isArray(json.data)) return { events: [], nextCursor: null };
  const events: Removal[] = [];
  for (const item of json.data) {
    if (!isObj(item) || !isObj(item.attributes)) continue;
    const a = item.attributes;
    if (a.kind !== undefined && a.kind !== 'remove') continue;
    const t = isoToSec(a.block_timestamp);
    const usd = num(a.volume_in_usd);
    if (t !== null && usd !== null) events.push({ t, usd, tx: str(a.tx_hash) });
  }
  const meta = isObj(json.meta) ? json.meta : {};
  return { events, nextCursor: str(meta.next_cursor) };
}

/** The 5-minute candles that end before `before`, priced in USD for `mint` (so pool orientation does not matter). */
export async function fetchCandles(cg: CoinGecko, pool: string, mint: string, before: number): Promise<Candle[]> {
  const json = await cg.get('ohlcv', `/onchain/networks/solana/pools/${pool}/ohlcv/minute`, {
    aggregate: '5',
    before_timestamp: String(before),
    limit: '300',
    currency: 'usd',
    token: mint,
  });
  return parseOhlcv(json);
}

const MAX_REMOVAL_PAGES = 5;

/** Liquidity removals between `from` and `to`. Only PumpSwap and Meteora DAMM v2 pools have them. */
export async function fetchRemovals(cg: CoinGecko, pool: string, from: number, to: number): Promise<Removal[]> {
  const out: Removal[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_REMOVAL_PAGES; page += 1) {
    const params: Record<string, string> = { kind: 'remove', per_page: '50', volume_in_usd_greater_than: '1' };
    if (cursor) params.cursor = cursor;
    const { events, nextCursor } = parseRemovals(
      await cg.get('liquidity_events', `/onchain/networks/solana/pools/${pool}/liquidity_events`, params),
    );
    out.push(...events.filter((e) => e.t >= from && e.t <= to));
    if (!nextCursor || events.length === 0) break;
    // Pages run newest first or oldest first; stop once a page has gone past the window either way.
    const first = (events[0] as Removal).t;
    const last = (events[events.length - 1] as Removal).t;
    if (first >= last ? last < from : last > to) break;
    cursor = nextCursor;
  }
  return out;
}

export const usesLiquidityEvents = (dex: string | null): boolean => dex !== null && LIQUIDITY_EVENT_DEXES.includes(dex);

export type WindowInput = {
  dex: string | null;
  p0: number | null;
  liq0: number | null;
  t0: number;
  t1: number;
  candles: Candle[];
  /** null when the DEX has no liquidity events or they could not be read. */
  removals: Removal[] | null;
  /** The pool at settlement, from pools/multi. */
  poolNow: Pool | null;
};

export type WindowResult = OutcomeResult & {
  pEnd: number | null;
  liqEnd: number | null;
  removedUsd: number | null;
  path: PricePath | null;
};

export const PATH_STEP_SEC = 15 * 60;

const round4 = (x: number): number => Number(x.toPrecision(4));

/** Price over the window as a ratio of p0, every 15 minutes, carrying the last close forward. */
export function pricePath(candles: Candle[], p0: number, t0: number, t1: number, removals: Removal[] | null): PricePath {
  const ratios: number[] = [];
  let i = 0;
  let last = p0;
  for (let t = t0; t <= t1; t += PATH_STEP_SEC) {
    while (i < candles.length && (candles[i] as Candle).t + 300 <= t) {
      last = (candles[i] as Candle).close;
      i += 1;
    }
    ratios.push(round4(last / p0));
  }
  return {
    stepSec: PATH_STEP_SEC,
    ratios,
    removals: (removals ?? []).map((r) => [r.t - t0, Math.round(r.usd)] as [number, number]),
  };
}

/** Applies the outcome rule to one card's window. */
export function evaluateWindow(w: WindowInput): WindowResult {
  const inWindow = w.candles.filter((c) => c.t > w.t0 - 300 && c.t < w.t1);
  const closes = inWindow.map((c) => c.close);
  const pEnd = inWindow[inWindow.length - 1]?.close ?? w.poolNow?.priceUsd ?? null;
  const liqEnd = w.poolNow?.liquidityUsd ?? null;
  const removedUsd = w.removals === null ? null : w.removals.reduce((s, r) => s + r.usd, 0);
  const result = decideOutcome({ dex: w.dex, p0: w.p0, liq0: w.liq0, closes, pEnd, liqEnd, removedUsd });
  const path = w.p0 && w.p0 > 0 ? pricePath(inWindow, w.p0, w.t0, w.t1, w.removals) : null;
  return { ...result, pEnd, liqEnd, removedUsd, path };
}
