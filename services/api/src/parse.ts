// Pure parsers for CoinGecko onchain responses and the OnchainNewToken (G4) stream.
// No Workers APIs here, so everything in this file runs under vitest in Node.

export const SOL_MINT = 'So11111111111111111111111111111111111111112';
const QUOTE_MINTS = new Set([
  SOL_MINT,
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

export type GraduationEvent = {
  mint: string;
  symbol: string | null;
  name: string | null;
  pool: string | null;
  fromPool: string | null;
  graduatedAt: number;
};

export type StreamMessage =
  | { kind: 'graduation'; event: GraduationEvent }
  | { kind: 'control'; type: string; detail: string | null }
  | { kind: 'ignored' };

export type Launchpad = {
  completed: boolean;
  completedAt: number | null;
  destinationPool: string | null;
  graduationPct: number | null;
};

export type TokenInfo = {
  symbol: string | null;
  name: string | null;
  gtScore: number | null;
  gtDetails: Record<string, number | null> | null;
  holders: number | null;
  top10Pct: number | null;
  devPct: number | null;
  mintAuth: string | null;
  freezeAuth: string | null;
  isHoneypot: string | null;
  isNsfw: boolean | null;
  gtVerified: boolean | null;
  imageUrl: string | null;
  launchpad: Launchpad | null;
};

export type Window = {
  buys: number | null;
  sells: number | null;
  buyers: number | null;
  sellers: number | null;
  unique: number | null;
};

export type Pool = {
  address: string;
  dex: string | null;
  baseMint: string | null;
  quoteMint: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  createdAt: number | null;
  h1: Window;
  volumeH1: number | null;
  priceChangeH1: number | null;
};

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function bool(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

export function isoToSec(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

/** "solana_ABC" becomes "ABC". */
export function mintFromId(id: unknown): string | null {
  if (typeof id !== 'string' || id.length === 0) return null;
  const i = id.indexOf('_');
  return i >= 0 ? id.slice(i + 1) : id;
}

export function isQuoteMint(mint: string): boolean {
  return QUOTE_MINTS.has(mint);
}

/** One message from wss://stream.coingecko.com/v1. Only Solana graduations become events. */
export function parseStreamMessage(raw: string, nowSec: number): StreamMessage {
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return { kind: 'ignored' };
  }
  if (!isObj(msg)) return { kind: 'ignored' };
  if (msg.c === 'G4') {
    const mint = str(msg.ta);
    if (msg.ty !== 'launchpad_graduated' || msg.n !== 'solana' || !mint) return { kind: 'ignored' };
    const t = num(msg.t);
    return {
      kind: 'graduation',
      event: {
        mint,
        symbol: str(msg.tsy),
        name: str(msg.tn),
        pool: str(msg.pa),
        fromPool: str(msg.fpa),
        graduatedAt: t !== null && t > 0 ? Math.floor(t) : nowSec,
      },
    };
  }
  if (typeof msg.type === 'string') {
    return { kind: 'control', type: msg.type, detail: str(msg.message) ?? str(msg.reason) };
  }
  if (typeof msg.code === 'number') {
    return { kind: 'control', type: `code_${msg.code}`, detail: str(msg.message) };
  }
  return { kind: 'ignored' };
}

export function parseLaunchpad(attrs: unknown): Launchpad | null {
  if (!isObj(attrs) || !isObj(attrs.launchpad_details)) return null;
  const lp = attrs.launchpad_details;
  return {
    completed: lp.completed === true,
    completedAt: isoToSec(lp.completed_at),
    destinationPool: str(lp.migrated_destination_pool_address),
    graduationPct: num(lp.graduation_percentage),
  };
}

/** Attributes of /onchain/networks/solana/tokens/{address}/info. */
export function parseTokenInfo(attrs: unknown): TokenInfo {
  const a: Obj = isObj(attrs) ? attrs : {};
  const holders: Obj = isObj(a.holders) ? a.holders : {};
  const dist: Obj = isObj(holders.distribution_percentage) ? holders.distribution_percentage : {};
  let gtDetails: Record<string, number | null> | null = null;
  if (isObj(a.gt_score_details)) {
    gtDetails = {};
    for (const [k, v] of Object.entries(a.gt_score_details)) gtDetails[k] = num(v);
  }
  return {
    symbol: str(a.symbol),
    name: str(a.name),
    gtScore: num(a.gt_score),
    gtDetails,
    holders: num(holders.count),
    top10Pct: num(dist.top_10),
    devPct: num(a.developer_holding_percentage),
    mintAuth: str(a.mint_authority),
    freezeAuth: str(a.freeze_authority),
    isHoneypot: str(a.is_honeypot),
    isNsfw: bool(a.is_nsfw),
    gtVerified: bool(a.gt_verified),
    imageUrl: str(a.image_url),
    launchpad: parseLaunchpad(a),
  };
}

function parseWindow(v: unknown): Window {
  const w: Obj = isObj(v) ? v : {};
  return {
    buys: num(w.buys),
    sells: num(w.sells),
    buyers: num(w.buyers),
    sellers: num(w.sellers),
    unique: num(w.unique_traders),
  };
}

/** One pool from new_pools, pools/multi or the pool megafilter. */
export function parsePool(item: unknown): Pool | null {
  if (!isObj(item) || !isObj(item.attributes)) return null;
  const a = item.attributes;
  const address = str(a.address);
  if (!address) return null;
  const rel: Obj = isObj(item.relationships) ? item.relationships : {};
  const relId = (key: string): string | null => {
    const r = rel[key];
    return isObj(r) && isObj(r.data) ? str(r.data.id) : null;
  };
  const tx: Obj = isObj(a.transactions) ? a.transactions : {};
  const vol: Obj = isObj(a.volume_usd) ? a.volume_usd : {};
  const chg: Obj = isObj(a.price_change_percentage) ? a.price_change_percentage : {};
  return {
    address,
    dex: relId('dex'),
    baseMint: mintFromId(relId('base_token')),
    quoteMint: mintFromId(relId('quote_token')),
    priceUsd: num(a.base_token_price_usd),
    liquidityUsd: num(a.reserve_in_usd),
    fdvUsd: num(a.fdv_usd),
    createdAt: isoToSec(a.pool_created_at),
    h1: parseWindow(tx.h1),
    volumeH1: num(vol.h1),
    priceChangeH1: num(chg.h1),
  };
}

export function parsePoolList(json: unknown): Pool[] {
  if (!isObj(json) || !Array.isArray(json.data)) return [];
  const out: Pool[] = [];
  for (const item of json.data) {
    const p = parsePool(item);
    if (p) out.push(p);
  }
  return out;
}

/** Items of /onchain/networks/solana/tokens/multi/{addresses}: mint, symbol, name and launchpad state. */
export function parseTokenList(
  json: unknown,
): { mint: string; symbol: string | null; name: string | null; launchpad: Launchpad | null }[] {
  if (!isObj(json) || !Array.isArray(json.data)) return [];
  const out: { mint: string; symbol: string | null; name: string | null; launchpad: Launchpad | null }[] = [];
  for (const item of json.data) {
    if (!isObj(item) || !isObj(item.attributes)) continue;
    const a = item.attributes;
    const mint = str(a.address) ?? mintFromId(item.id);
    if (!mint) continue;
    out.push({ mint, symbol: str(a.symbol), name: str(a.name), launchpad: parseLaunchpad(a) });
  }
  return out;
}

export function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/** Below these at the first hour, a graduate cannot become a class candidate, so its Token Info is not fetched. */
export const MIN_LIQUIDITY_USD = 3000;
export const MIN_UNIQUE_TRADERS_H1 = 10;

export function isViableAtFirstHour(pool: Pool | null): boolean {
  if (!pool) return false;
  const traders = pool.h1.unique ?? pool.h1.buyers ?? 0;
  return (pool.liquidityUsd ?? 0) >= MIN_LIQUIDITY_USD && traders >= MIN_UNIQUE_TRADERS_H1;
}
