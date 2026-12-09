import { describe, expect, it } from 'vitest';
import newPools from './fixtures/new_pools.json';
import poolsMulti from './fixtures/pools_multi.json';
import stream from './fixtures/stream.json';
import tokenInfo from './fixtures/token_info.json';
import tokensMulti from './fixtures/tokens_multi.json';
import {
  isQuoteMint,
  isViableAtFirstHour,
  MIN_LIQUIDITY_USD,
  MIN_UNIQUE_TRADERS_H1,
  mintFromId,
  num,
  parsePoolList,
  parseStreamMessage,
  parseTokenInfo,
  parseTokenList,
  SOL_MINT,
} from '../src/parse';

const NOW = 1_796_620_000;
const frame = (o: unknown) => JSON.stringify(o);

describe('parseStreamMessage', () => {
  it('turns a Solana launchpad graduation into an event', () => {
    const m = parseStreamMessage(frame(stream.graduated), NOW);
    expect(m).toEqual({
      kind: 'graduation',
      event: {
        mint: '3Py1u2FKYbscebH4S4nGPKb3CD25NvfhpYNiNZReNQVi',
        symbol: '0xB00B5',
        name: '0xB00B5',
        pool: 'Hw5TXSpFuoqFt8yzyh39gFmivHYr5JjYzkrxk5Zfxjp',
        fromPool: 'BcpAmGwh7cbTpEUipQR9MBMwpoGETVAAeZVk3uvStaV7',
        graduatedAt: 1796616848,
      },
    });
  });

  it('keeps a graduation whose destination pool is not known yet', () => {
    const m = parseStreamMessage(frame(stream.graduatedNoPool), NOW);
    expect(m.kind).toBe('graduation');
    if (m.kind === 'graduation') {
      expect(m.event.pool).toBeNull();
      expect(m.event.symbol).toBeNull();
    }
  });

  it('ignores new tokens, other networks and junk', () => {
    expect(parseStreamMessage(frame(stream.launchpadNew), NOW).kind).toBe('ignored');
    expect(parseStreamMessage(frame(stream.dexNewBase), NOW).kind).toBe('ignored');
    expect(parseStreamMessage('not json', NOW).kind).toBe('ignored');
    expect(parseStreamMessage(frame({ c: 'G4', ty: 'launchpad_graduated', n: 'solana' }), NOW).kind).toBe('ignored');
  });

  it('reads control frames', () => {
    expect(parseStreamMessage(frame(stream.confirm), NOW)).toMatchObject({ kind: 'control', type: 'confirm_subscription' });
    expect(parseStreamMessage(frame(stream.subscribed), NOW)).toMatchObject({ kind: 'control', type: 'code_2000' });
    expect(parseStreamMessage(frame(stream.established), NOW)).toMatchObject({ kind: 'control', type: 'code_3000' });
    expect(parseStreamMessage(frame(stream.welcome), NOW)).toMatchObject({ kind: 'control', type: 'welcome' });
  });

  it('falls back to now when the timestamp is missing', () => {
    const m = parseStreamMessage(frame({ ...stream.graduated, t: null }), NOW);
    expect(m.kind === 'graduation' && m.event.graduatedAt).toBe(NOW);
  });
});

describe('parseTokenInfo', () => {
  it('reads the evidence fields from a real Token Info response', () => {
    const info = parseTokenInfo(tokenInfo.data.attributes);
    expect(info.mintAuth).toBe('no');
    expect(info.freezeAuth).toBe('no');
    expect(info.isNsfw).toBe(false);
    expect(info.gtVerified).toBe(false);
    expect(info.devPct).toBe(0);
    expect(info.launchpad).toMatchObject({ completed: true, graduationPct: 100 });
    expect(info.launchpad?.destinationPool).toBe('ALbYZkpZHCjDYCa3UTHjWhZig4xVPBMDVf5LkvHnAP6s');
    expect(info.launchpad?.completedAt).toBe(Math.floor(Date.parse('2026-12-09T08:03:59.000Z') / 1000));
    expect(info.gtDetails).toMatchObject({ pool: 0, holders: 0 });
  });

  it('copes with empty and missing fields', () => {
    const info = parseTokenInfo({ holders: { count: null, distribution_percentage: null }, gt_score: null });
    expect(info.holders).toBeNull();
    expect(info.top10Pct).toBeNull();
    expect(info.gtScore).toBeNull();
    expect(info.launchpad).toBeNull();
    expect(parseTokenInfo(undefined).symbol).toBeNull();
  });

  it('reads holder concentration when present', () => {
    const info = parseTokenInfo({
      gt_score: 72.75,
      holders: { count: 19901, distribution_percentage: { top_10: '32.95', '11_20': 7.14 } },
    });
    expect(info.gtScore).toBe(72.75);
    expect(info.holders).toBe(19901);
    expect(info.top10Pct).toBe(32.95);
  });
});

describe('pool and token lists', () => {
  it('parses pools with dex, base mint and first-hour flow', () => {
    const pools = parsePoolList(newPools);
    expect(pools.length).toBe(newPools.data.length);
    const swap = pools.find((p) => p.dex === 'pumpswap');
    expect(swap?.baseMint).toBe('EV71rJXbLJyL13TrJ1bFPNbmdPgf8TNWsuconba2ZeBS');
    expect(swap?.quoteMint).toBe(SOL_MINT);
    expect(typeof swap?.liquidityUsd).toBe('number');
    expect(swap?.h1).toHaveProperty('unique');
    expect(swap?.createdAt).toBe(Math.floor(Date.parse('2026-12-09T08:03:59Z') / 1000));
  });

  it('parses pools/multi', () => {
    const [pool] = parsePoolList(poolsMulti);
    expect(pool?.address).toBe('FUgUkCjsXfe7nsJNur6r5P2caPQziYaVPkkK8mtE6g9g');
    expect(pool?.priceUsd).not.toBeNull();
  });

  it('reads launchpad state from tokens/multi', () => {
    const [t] = parseTokenList(tokensMulti);
    expect(t?.mint).toBe('EV71rJXbLJyL13TrJ1bFPNbmdPgf8TNWsuconba2ZeBS');
    expect(t?.launchpad?.completed).toBe(true);
  });

  it('ignores malformed lists', () => {
    expect(parsePoolList(null)).toEqual([]);
    expect(parsePoolList({ data: [null, { attributes: {} }] })).toEqual([]);
    expect(parseTokenList({ data: 'nope' })).toEqual([]);
  });
});

describe('isViableAtFirstHour', () => {
  const pool = (liquidityUsd: number | null, unique: number | null, buyers: number | null = null) => ({
    ...parsePoolList(poolsMulti)[0]!,
    liquidityUsd,
    h1: { buys: null, sells: null, buyers, sellers: null, unique },
  });

  it('keeps graduates with real liquidity and traders', () => {
    expect(isViableAtFirstHour(pool(5000, 40))).toBe(true);
    expect(isViableAtFirstHour(pool(MIN_LIQUIDITY_USD, MIN_UNIQUE_TRADERS_H1))).toBe(true);
  });

  it('skips dead or thin graduates', () => {
    expect(isViableAtFirstHour(null)).toBe(false);
    expect(isViableAtFirstHour(pool(2999, 500))).toBe(false);
    expect(isViableAtFirstHour(pool(50_000, 3))).toBe(false);
    expect(isViableAtFirstHour(pool(null, 50))).toBe(false);
  });

  it('falls back to buyers when unique traders are missing', () => {
    expect(isViableAtFirstHour(pool(8000, null, 25))).toBe(true);
  });
});

describe('helpers', () => {
  it('converts numbers and ids', () => {
    expect(num('1.5')).toBe(1.5);
    expect(num('')).toBeNull();
    expect(num('abc')).toBeNull();
    expect(mintFromId('solana_ABC')).toBe('ABC');
    expect(isQuoteMint(SOL_MINT)).toBe(true);
    expect(isQuoteMint('EV71rJXbLJyL13TrJ1bFPNbmdPgf8TNWsuconba2ZeBS')).toBe(false);
  });
});
