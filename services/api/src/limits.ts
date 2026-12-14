// Per-client request budgets. The free plan caps D1 at 5 million rows read and 100,000 rows written a
// day for the whole game, and one busy client could spend that alone (on 12 Dec an internal job did,
// and D1 refused reads until midnight UTC). Each budget is counted per IP address in each Cloudflare
// location, over 60 seconds, by the Workers Rate Limiting bindings named in wrangler.jsonc.

import type { Env } from './env';

/** Reads that scan many rows: a practice round, the boards and the health counters. */
const HEAVY_READS = new Set(['/v1/practice', '/v1/leaderboard', '/v1/health']);

export type LimitKind = 'read' | 'heavy' | 'write';

/** Which budget a request spends. */
export function limitKind(method: string, path: string): LimitKind {
  if (method !== 'GET' && method !== 'HEAD') return 'write';
  return HEAVY_READS.has(path) ? 'heavy' : 'read';
}

/** Requests allowed per IP per minute for each budget; wrangler.jsonc must say the same. */
export const LIMITS: Record<LimitKind, number> = { read: 120, heavy: 30, write: 30 };

function binding(env: Env, kind: LimitKind): RateLimit | undefined {
  if (kind === 'write') return env.RATE_WRITE;
  return kind === 'heavy' ? env.RATE_HEAVY : env.RATE_READ;
}

/**
 * True when this request's IP has spent its budget for the minute. Requests without a client IP
 * (local tests) and Workers without the bindings are never limited.
 */
export async function overLimit(env: Env, request: Request, path: string): Promise<boolean> {
  const ip = request.headers.get('cf-connecting-ip');
  if (!ip) return false;
  const kind = limitKind(request.method, path);
  const limiter = binding(env, kind);
  if (!limiter) return false;
  try {
    const { success } = await limiter.limit({ key: `${kind}:${ip}` });
    return !success;
  } catch (e) {
    // A limiter outage should not take the game down with it, but it should show in the logs.
    console.warn('rate limiter failed', kind, e instanceof Error ? e.message : String(e));
    return false;
  }
}

export function tooMany(): Response {
  return Response.json(
    { error: 'Too many requests from this connection. Wait a minute and try again.', code: 'rate_limited' },
    { status: 429, headers: { 'retry-after': '60' } },
  );
}
