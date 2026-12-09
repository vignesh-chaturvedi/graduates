import type { Recorder } from './recorder';

export interface Env {
  DB: D1Database;
  RECORDER: DurableObjectNamespace<Recorder>;
  /** Set with `wrangler secret put COINGECKO_API_KEY`. Never commit it. */
  COINGECKO_API_KEY?: string;
  DAILY_CREDIT_CAP?: string;
}

export const nowSec = (): number => Math.floor(Date.now() / 1000);

/** UTC day, for the credit meter. */
export const utcDay = (sec: number): string => new Date(sec * 1000).toISOString().slice(0, 10);
