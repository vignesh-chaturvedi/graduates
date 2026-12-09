import { describe, expect, it } from 'vitest';
import { decodeSignature, verifyEd25519 } from '../src/auth';
import { parseTopHolders } from '../src/classes';
import { evaluateWindow, parseOhlcv, parseRemovals, pricePath, type Candle } from '../src/settle';
import ohlcvFixture from './fixtures/ohlcv.json';
import topHoldersFixture from './fixtures/top_holders.json';
import { base58Encode, buildLockMessage, buildSignInMessage, parseSignInMessage, toBase64, utf8 } from '../src/shared';

const T0 = 1_797_000_000;
const T1 = T0 + 86_400;

describe('OHLCV', () => {
  it('reads closes oldest first and skips bad rows', () => {
    const json = {
      data: {
        attributes: {
          ohlcv_list: [
            [T0 + 600, 1, 1, 1, 1.2, 10],
            [T0 + 300, 1, 1, 1, 0.9, 10],
            [T0, 1, 1, 1, 1.0, 10],
            [T0 + 900, 1, 1, 1, 0, 10],
            ['x'],
          ],
        },
      },
    };
    expect(parseOhlcv(json)).toEqual([
      { t: T0, close: 1 },
      { t: T0 + 300, close: 0.9 },
      { t: T0 + 600, close: 1.2 },
    ]);
    expect(parseOhlcv({})).toEqual([]);
    const real = parseOhlcv(ohlcvFixture);
    expect(real.length).toBe(4);
    expect(real[0]!.t).toBeLessThan(real[3]!.t);
  });
});

describe('liquidity events', () => {
  it('reads removals and the cursor', () => {
    const json = {
      data: [
        { attributes: { kind: 'remove', block_timestamp: '2026-12-11T10:00:00Z', volume_in_usd: '1500.5', tx_hash: 'abc' } },
        { attributes: { kind: 'add', block_timestamp: '2026-12-11T09:00:00Z', volume_in_usd: '99' } },
        { attributes: { kind: 'remove', block_timestamp: 'bad', volume_in_usd: '1' } },
      ],
      meta: { next_cursor: 'c2' },
    };
    const r = parseRemovals(json);
    expect(r.events).toEqual([{ t: Date.parse('2026-12-11T10:00:00Z') / 1000, usd: 1500.5, tx: 'abc' }]);
    expect(r.nextCursor).toBe('c2');
    expect(parseRemovals({ data: [], meta: { next_cursor: null } }).nextCursor).toBeNull();
  });
});

describe('settlement window', () => {
  const candles: Candle[] = [
    { t: T0 - 600, close: 5 },
    { t: T0 - 120, close: 1 },
    { t: T0 + 3600, close: 0.7 },
    { t: T1 - 300, close: 1.3 },
    { t: T1 + 300, close: 0.01 },
  ];
  const pool = {
    address: 'P',
    dex: 'pumpswap',
    baseMint: 'M',
    quoteMint: null,
    priceUsd: 1.25,
    liquidityUsd: 9000,
    fdvUsd: null,
    createdAt: null,
    h1: { buys: null, sells: null, buyers: null, sellers: null, unique: null },
    volumeH1: null,
    priceChangeH1: null,
  };

  it('uses only candles inside the window and the last close as the end price', () => {
    const r = evaluateWindow({ dex: 'pumpswap', p0: 1, liq0: 10_000, t0: T0, t1: T1, candles, removals: [], poolNow: pool });
    expect(r).toMatchObject({ outcome: 'S', pEnd: 1.3, liqEnd: 9000, removedUsd: 0, minRatio: 0.7 });
    expect(r.path?.ratios.length).toBe(97);
    expect(r.path?.ratios[0]).toBe(1);
    expect(r.path?.ratios[96]).toBe(1.3);
  });

  it('rugs on removals and records them on the path', () => {
    const r = evaluateWindow({
      dex: 'pumpswap',
      p0: 1,
      liq0: 10_000,
      t0: T0,
      t1: T1,
      candles,
      removals: [{ t: T0 + 7200, usd: 6000, tx: null }],
      poolNow: pool,
    });
    expect(r).toMatchObject({ outcome: 'R', reason: 'liquidity', removedRatio: 0.6 });
    expect(r.path?.removals).toEqual([[7200, 6000]]);
  });

  it("falls back to the pool's last price when nothing traded", () => {
    const r = evaluateWindow({ dex: 'raydium', p0: 1, liq0: 10_000, t0: T0, t1: T1, candles: [], removals: null, poolNow: pool });
    expect(r).toMatchObject({ outcome: 'S', pEnd: 1.25 });
    const v = evaluateWindow({ dex: 'raydium', p0: 1, liq0: 10_000, t0: T0, t1: T1, candles: [], removals: null, poolNow: null });
    expect(v).toMatchObject({ outcome: 'V', reason: 'no_price' });
  });

  it('carries the last close forward on the path', () => {
    const p = pricePath([{ t: T0 + 1000, close: 2 }], 1, T0, T0 + 3600, null);
    expect(p.ratios).toEqual([1, 1, 2, 2, 2]);
  });
});

describe('top holders', () => {
  it('summarizes unrealized gains when present', () => {
    const json = {
      data: {
        attributes: {
          holders: [
            { label: 'LP', percentage: '17.4', unrealized_pnl_percentage: null },
            { label: null, percentage: '2.0', unrealized_pnl_percentage: '120.5' },
            { label: null, percentage: '1.5', unrealized_pnl_percentage: '-40' },
            { address: 'x' },
          ],
        },
      },
    };
    expect(parseTopHolders(json)).toEqual({ count: 3, sharePct: 3.5, inProfit: 1, avgUnrealizedPnlPct: 40.25 });
    expect(parseTopHolders({ data: { attributes: { holders: [] } } })).toBeNull();
    expect(parseTopHolders(topHoldersFixture)).toMatchObject({ count: 9, inProfit: 8 });
  });
});

describe('signatures', () => {
  it('verifies Ed25519 over sign-in and lock messages, in base58 or base64', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const publicKey = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    const wallet = base58Encode(publicKey);
    const siws = buildSignInMessage({ domain: 'graduates', address: wallet, nonce: 'a1b2c3d4e5f60718', issuedAt: '2026-12-10T13:00:00Z' });
    expect(parseSignInMessage(siws)?.address).toBe(wallet);
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, utf8(siws)));
    expect(await verifyEd25519(publicKey, utf8(siws), decodeSignature(base58Encode(sig))!)).toBe(true);
    expect(await verifyEd25519(publicKey, utf8(siws), decodeSignature(toBase64(sig))!)).toBe(true);

    const lock = buildLockMessage({
      classId: 1,
      calls: ['S', 'R', 'R', 'S', 'R'],
      slate: '0123456789abcdef',
      wallet,
      nonce: 'a1b2c3d4e5f60718',
      issuedAt: '2026-12-10T13:05:00Z',
    });
    expect(await verifyEd25519(publicKey, utf8(lock), sig)).toBe(false);
    expect(decodeSignature('short')).toBeNull();
  });
});
