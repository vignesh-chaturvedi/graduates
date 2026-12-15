import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  APP_ORIGIN,
  LEGACY_SIGN_IN_DOMAINS,
  SIGN_IN_DOMAIN,
  isOurSignInDomain,
  base58Decode,
  base58Encode,
  buildLockMessage,
  buildSignInMessage,
  CLASS_LAYOUT,
  closeSealData,
  decodeClassAccount,
  decodeSealAccount,
  fromHex,
  i64le,
  isAddress,
  LEDGER_ADMIN,
  LEDGER_PROGRAM_ID,
  lockHash,
  openClassData,
  parseLockMessage,
  parseSignInMessage,
  SEAL_LAYOUT,
  sealData,
  settleClassData,
  slateHash,
  toHex,
  u32le,
  type LockFields,
} from '../src';

const WALLET = '9oWz3kq7HcY5mPq2vTt8fRrXb1dLsZ6aGn4uJhEw2Vcy';

describe('base58 and bytes', () => {
  it('decodes the program and admin addresses to the bytes in the Rust program', () => {
    expect([...base58Decode(LEDGER_PROGRAM_ID)!]).toEqual([
      248, 88, 98, 34, 87, 165, 163, 164, 82, 165, 192, 96, 164, 177, 152, 55, 216, 188, 183, 195, 82, 64, 181, 81, 16,
      213, 89, 68, 10, 116, 184, 48,
    ]);
    expect([...base58Decode(LEDGER_ADMIN)!].slice(0, 4)).toEqual([177, 51, 160, 13]);
  });

  it('round-trips, keeps leading zeros and rejects bad characters', () => {
    expect(toHex(base58Decode('11111111111111111111111111111111')!)).toBe('00'.repeat(32));
    expect(base58Encode(Uint8Array.of(0, 0, 1))).toBe('112');
    for (let n = 0; n < 50; n += 1) {
      const bytes = Uint8Array.from({ length: 1 + (n % 40) }, (_, i) => (n * 31 + i * 17) & 0xff);
      expect(toHex(base58Decode(base58Encode(bytes))!)).toBe(toHex(bytes));
    }
    expect(base58Decode('0OIl')).toBeNull();
    expect(isAddress(WALLET)).toBe(true);
    expect(isAddress('abc')).toBe(false);
  });

  it('writes little-endian integers', () => {
    expect([...u32le(14)]).toEqual([14, 0, 0, 0]);
    expect(toHex(i64le(1_796_907_600))).toBe('50a21a6b00000000');
    expect(toHex(i64le(-1))).toBe('ff'.repeat(8));
    expect(fromHex('zz')).toBeNull();
  });
});

describe('lock message', () => {
  const fields: LockFields = {
    classId: 14,
    calls: ['S', 'R', 'S', 'S', 'R'],
    slate: '9f2c41d07ab3e5c8',
    wallet: WALLET,
    nonce: '4c1f0b9e2a7d5e31',
    issuedAt: '2026-12-11T13:04:12Z',
  };
  const text = [
    'Graduates: lock my calls',
    'Class: 14',
    'Calls: 1 Survive, 2 Rug, 3 Survive, 4 Survive, 5 Rug',
    'Slate: 9f2c41d07ab3e5c8',
    `Wallet: ${WALLET}`,
    'Nonce: 4c1f0b9e2a7d5e31',
    'Issued at: 2026-12-11T13:04:12Z',
  ].join('\n');

  it('builds the documented format and parses it back', () => {
    expect(buildLockMessage(fields)).toBe(text);
    expect(parseLockMessage(text)).toEqual(fields);
  });

  it('rejects anything but the canonical form', () => {
    expect(parseLockMessage(`${text}\n`)).toBeNull();
    expect(parseLockMessage(text.replace('2 Rug', '2 rug'))).toBeNull();
    expect(parseLockMessage(text.replace('1 Survive, ', ''))).toBeNull();
    expect(parseLockMessage(text.replace('3 Survive', '4 Survive'))).toBeNull();
    expect(parseLockMessage(text.replace('Class: 14', 'Class: 014'))).toBeNull();
    expect(parseLockMessage(text.replace(WALLET, 'not-a-wallet'))).toBeNull();
    expect(parseLockMessage(text.replace('Calls: 1', 'Calls:  1'))).toBeNull();
  });

  it('hashes the message for the seal', async () => {
    const expected = createHash('sha256').update(text, 'utf8').digest('hex');
    expect(toHex(await lockHash(text))).toBe(expected);
  });
});

describe('slate hash', () => {
  it('hashes the class number, the sorted mints and T0', async () => {
    const mints = ['Emint', 'Amint', 'Cmint', 'Bmint', 'Dmint'];
    const expected = createHash('sha256').update('14\nAmint\nBmint\nCmint\nDmint\nEmint\n1797469200').digest('hex');
    expect(await slateHash(14, mints, 1_797_469_200)).toBe(expected);
    expect(await slateHash(14, [...mints].reverse(), 1_797_469_200)).toBe(expected);
  });
});

describe('Sign In With Solana', () => {
  const full = {
    domain: 'graduates',
    address: WALLET,
    statement: 'Sign in to Graduates.',
    uri: 'graduates://',
    version: '1',
    chainId: 'solana:devnet',
    nonce: 'a1b2c3d4e5f60718',
    issuedAt: '2026-12-10T13:00:00.000Z',
    expirationTime: '2026-12-10T13:01:00.000Z',
    notBefore: '2026-12-10T13:00:00.000Z',
    requestId: 'r1',
    resources: ['graduates://settings', 'graduates://wallet'],
  };

  it('builds the wallet-standard text', () => {
    expect(buildSignInMessage(full)).toBe(
      [
        `graduates wants you to sign in with your Solana account:`,
        WALLET,
        '',
        'Sign in to Graduates.',
        '',
        'URI: graduates://',
        'Version: 1',
        'Chain ID: solana:devnet',
        'Nonce: a1b2c3d4e5f60718',
        'Issued At: 2026-12-10T13:00:00.000Z',
        'Expiration Time: 2026-12-10T13:01:00.000Z',
        'Not Before: 2026-12-10T13:00:00.000Z',
        'Request ID: r1',
        'Resources:',
        '- graduates://settings',
        '- graduates://wallet',
      ].join('\n'),
    );
  });

  it('parses messages with and without a statement or fields', () => {
    expect(parseSignInMessage(buildSignInMessage(full))).toEqual(full);
    const bare = { domain: 'graduates', address: WALLET, nonce: 'a1b2c3d4e5f60718' };
    expect(parseSignInMessage(buildSignInMessage(bare))).toEqual(bare);
    expect(parseSignInMessage(buildSignInMessage({ domain: 'graduates', address: WALLET }))).toEqual({
      domain: 'graduates',
      address: WALLET,
    });
    expect(parseSignInMessage(`${buildSignInMessage(full)}\n`)).toEqual(full);
  });

  it('rejects malformed text', () => {
    expect(parseSignInMessage('hello')).toBeNull();
    expect(parseSignInMessage(`graduates wants you to sign in with your Solana account:\nnope`)).toBeNull();
    expect(parseSignInMessage(buildSignInMessage(full).replace('Nonce:', 'Nonse:'))).toBeNull();
    expect(parseSignInMessage(`${buildSignInMessage(full)}\nNonce: again`)).toBeNull();
  });
});

describe('ledger layouts', () => {
  const hash = Uint8Array.from({ length: 32 }, (_, i) => i);

  it('encodes instruction data like the Rust program reads it', () => {
    const open = openClassData(14, hash, 1_797_469_200, 1_797_512_400);
    expect(open.length).toBe(53);
    expect(open[0]).toBe(1);
    expect([...open.slice(1, 5)]).toEqual([14, 0, 0, 0]);
    expect(toHex(open.slice(5, 37))).toBe(toHex(hash));
    expect(toHex(open.slice(37, 45))).toBe(toHex(i64le(1_797_469_200)));
    expect(sealData(14, hash).length).toBe(37);
    expect([...settleClassData(14, 0b10110, 0b00001)]).toEqual([3, 14, 0, 0, 0, 0b10110, 0b00001]);
    expect([...closeSealData(14)]).toEqual([4, 14, 0, 0, 0]);
    expect(() => sealData(14, new Uint8Array(31))).toThrow();
  });

  it('decodes class and seal accounts', () => {
    const c = new Uint8Array(CLASS_LAYOUT.len);
    c[0] = 2;
    c.set(u32le(14), CLASS_LAYOUT.id);
    c.set(hash, CLASS_LAYOUT.slateHash);
    c.set(i64le(100), CLASS_LAYOUT.opensAt);
    c.set(i64le(200), CLASS_LAYOUT.locksAt);
    c[CLASS_LAYOUT.outcomes] = 0b10110;
    c[CLASS_LAYOUT.voidMask] = 1;
    c[CLASS_LAYOUT.settled] = 1;
    expect(decodeClassAccount(c)).toMatchObject({ id: 14, opensAt: 100, locksAt: 200, survivedMask: 0b10110, voidMask: 1, settled: true });
    expect(decodeClassAccount(c.slice(1))).toBeNull();

    const s = new Uint8Array(SEAL_LAYOUT.len);
    s[0] = 3;
    s.set(base58Decode(WALLET)!, SEAL_LAYOUT.player);
    s.set(u32le(14), SEAL_LAYOUT.classId);
    s.set(hash, SEAL_LAYOUT.lockHash);
    s.set(i64le(150), SEAL_LAYOUT.sealedAt);
    const seal = decodeSealAccount(s)!;
    expect(base58Encode(seal.player)).toBe(WALLET);
    expect(seal).toMatchObject({ classId: 14, sealedAt: 150 });
    expect(toHex(seal.lockHash)).toBe(toHex(hash));
  });
});

describe('sign-in domain', () => {
  it('is the host of the app origin, which wallets check against the identity', () => {
    expect(new URL(APP_ORIGIN).protocol).toBe('https:');
    expect(new URL(APP_ORIGIN).host).toBe(SIGN_IN_DOMAIN);
  });

  it('accepts the current domain and the ones earlier builds used, and nothing else', () => {
    expect(isOurSignInDomain(SIGN_IN_DOMAIN)).toBe(true);
    for (const d of LEGACY_SIGN_IN_DOMAINS) expect(isOurSignInDomain(d)).toBe(true);
    expect(isOurSignInDomain('graduates')).toBe(true);
    expect(isOurSignInDomain('evil.example')).toBe(false);
    expect(isOurSignInDomain(undefined)).toBe(false);
    expect(isOurSignInDomain('custom.example', 'custom.example')).toBe(true);
  });
});
