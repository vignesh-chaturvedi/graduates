import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { LIMITS, limitKind, overLimit, tooMany } from '../src/limits';

/** A limiter that allows `allow` calls per key, like the binding does within one minute. */
function fakeLimiter(allow: number) {
  const seen = new Map<string, number>();
  return {
    keys: seen,
    async limit({ key }: { key: string }) {
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return { success: n <= allow };
    },
  };
}

const req = (method: string, path: string, ip: string | null = '203.0.113.7') =>
  new Request(`https://api.test${path}`, { method, headers: ip ? { 'cf-connecting-ip': ip } : {} });

describe('limitKind', () => {
  it('sorts requests into budgets', () => {
    expect(limitKind('GET', '/v1/class/current')).toBe('read');
    expect(limitKind('GET', '/v1/practice')).toBe('heavy');
    expect(limitKind('GET', '/v1/leaderboard')).toBe('heavy');
    expect(limitKind('GET', '/v1/health')).toBe('heavy');
    expect(limitKind('POST', '/v1/auth/nonce')).toBe('write');
    expect(limitKind('DELETE', '/v1/me')).toBe('write');
  });

  it('matches the numbers in wrangler.jsonc', () => {
    expect(LIMITS).toEqual({ read: 120, heavy: 30, write: 30 });
  });
});

describe('overLimit', () => {
  it('limits each IP and budget on its own', async () => {
    const heavy = fakeLimiter(2);
    const read = fakeLimiter(5);
    const env = { RATE_HEAVY: heavy, RATE_READ: read } as unknown as Env;
    expect(await overLimit(env, req('GET', '/v1/practice'), '/v1/practice')).toBe(false);
    expect(await overLimit(env, req('GET', '/v1/practice'), '/v1/practice')).toBe(false);
    expect(await overLimit(env, req('GET', '/v1/practice'), '/v1/practice')).toBe(true);
    // Another IP has its own budget, and ordinary reads have theirs.
    expect(await overLimit(env, req('GET', '/v1/practice', '198.51.100.9'), '/v1/practice')).toBe(false);
    expect(await overLimit(env, req('GET', '/v1/class/current'), '/v1/class/current')).toBe(false);
    expect([...heavy.keys.keys()]).toEqual(['heavy:203.0.113.7', 'heavy:198.51.100.9']);
  });

  it('never limits without a client IP, a binding, or a working limiter', async () => {
    const env = { RATE_WRITE: fakeLimiter(0) } as unknown as Env;
    expect(await overLimit(env, req('POST', '/v1/drip', null), '/v1/drip')).toBe(false);
    expect(await overLimit({} as Env, req('POST', '/v1/drip'), '/v1/drip')).toBe(false);
    const broken = { RATE_WRITE: { limit: () => Promise.reject(new Error('down')) } } as unknown as Env;
    expect(await overLimit(broken, req('POST', '/v1/drip'), '/v1/drip')).toBe(false);
    expect(await overLimit(env, req('POST', '/v1/drip'), '/v1/drip')).toBe(true);
  });

  it('answers 429 with a reason and a retry time', async () => {
    const res = tooMany();
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(await res.json()).toMatchObject({ code: 'rate_limited' });
  });
});
