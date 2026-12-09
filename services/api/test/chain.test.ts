import { describe, expect, it } from 'vitest';
import { matchSeal } from '../src/chain';
import { fillPushText } from '../src/push';
import { legalPage, legalResponse } from '../src/legal-pages';
import { SEAL_LAYOUT, base58Encode, toHex } from '../src/shared';

const player = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const wallet = base58Encode(player);
const lockHash = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
const CLASS_ID = 7;
const SEALED_AT = 1_797_000_123;

function sealBytes(over: { classId?: number; player?: Uint8Array; hash?: Uint8Array; len?: number } = {}): Uint8Array {
  const d = new Uint8Array(over.len ?? SEAL_LAYOUT.len);
  if (d.length < SEAL_LAYOUT.len) return d;
  const v = new DataView(d.buffer);
  d[0] = SEAL_LAYOUT.disc;
  d.set(over.player ?? player, SEAL_LAYOUT.player);
  v.setUint32(SEAL_LAYOUT.classId, over.classId ?? CLASS_ID, true);
  d.set(over.hash ?? lockHash, SEAL_LAYOUT.lockHash);
  v.setBigInt64(SEAL_LAYOUT.sealedAt, BigInt(SEALED_AT), true);
  d[SEAL_LAYOUT.bump] = 254;
  return d;
}

describe('matchSeal', () => {
  it('accepts the seal of this lock and reports when it landed', () => {
    expect(matchSeal(sealBytes(), CLASS_ID, wallet, toHex(lockHash))).toEqual({ status: 'sealed', sealedAt: SEALED_AT });
  });

  it('refuses a seal whose hash differs from the lock', () => {
    const other = lockHash.slice();
    other[0] = 0;
    expect(matchSeal(sealBytes({ hash: other }), CLASS_ID, wallet, toHex(lockHash))).toEqual({
      status: 'mismatch',
      reason: 'the sealed hash differs from your lock',
    });
  });

  it('refuses a seal for another wallet or class', () => {
    const someoneElse = player.slice().reverse();
    expect(matchSeal(sealBytes({ player: someoneElse }), CLASS_ID, wallet, toHex(lockHash)).status).toBe('mismatch');
    expect(matchSeal(sealBytes({ classId: CLASS_ID + 1 }), CLASS_ID, wallet, toHex(lockHash)).status).toBe('mismatch');
  });

  it('refuses data that is not a seal account', () => {
    expect(matchSeal(sealBytes({ len: 40 }), CLASS_ID, wallet, toHex(lockHash))).toEqual({
      status: 'mismatch',
      reason: 'not a seal account',
    });
  });
});

describe('push text', () => {
  const C6 = 1_796_907_600 + 5 * 43_200; // class 6 opens
  it('promises x1.5 only inside the early window', () => {
    expect(fillPushText('Five new graduates. {open}', 6, C6 + 60)).toBe('Five new graduates. Call it in the first 30 minutes for x1.5.');
    expect(fillPushText('Five new graduates. {open}', 6, C6 + 90 * 60)).toBe('Five new graduates. It takes calls for another 11 hours.');
  });

  it('says how long is left when the push goes out', () => {
    expect(fillPushText('Class 6 locks in {left}', 6, C6 + 6 * 3600)).toBe('Class 6 locks in 6 hours');
    expect(fillPushText('Class 6 locks in {left}', 6, C6 + 11 * 3600 + 20 * 60)).toBe('Class 6 locks in 1 hour');
    expect(fillPushText('No placeholders.', 6, C6)).toBe('No placeholders.');
  });
});

describe('legal pages', () => {
  it('serves both documents as escaped HTML with the attribution', () => {
    const privacy = legalResponse('/privacy');
    const terms = legalResponse('/terms');
    expect(privacy?.headers.get('content-type')).toContain('text/html');
    expect(terms).not.toBeNull();
    expect(legalResponse('/other')).toBeNull();
  });

  it('escapes the text', () => {
    const html = legalPage({ title: 'A <b> & "c"', updated: 'today', intro: "it's", sections: [{ heading: 'h', paragraphs: ['<script>'] }] });
    expect(html).toContain('A &lt;b&gt; &amp; &quot;c&quot;');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('Powered by Coingecko API');
  });
});
