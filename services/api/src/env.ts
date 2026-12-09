import type { Recorder } from './recorder';

export interface Env {
  DB: D1Database;
  RECORDER: DurableObjectNamespace<Recorder>;
  /** Set with `wrangler secret put COINGECKO_API_KEY`. Never commit it. */
  COINGECKO_API_KEY?: string;
  DAILY_CREDIT_CAP?: string;
  /** Bearer token for /admin routes; set with `wrangler secret put ADMIN_TOKEN` (at least 32 characters). */
  ADMIN_TOKEN?: string;
  /** The ledger oracle's keypair as a JSON array of 64 bytes; set with `wrangler secret put ORACLE_KEYPAIR`. */
  ORACLE_KEYPAIR?: string;
  /** Devnet RPC for the ledger program. Defaults to the public endpoint. */
  SOLANA_RPC_URL?: string;
  /** Overrides the domain expected in sign-in messages (default "graduates"). */
  SIGN_IN_DOMAIN?: string;
}

export const nowSec = (): number => Math.floor(Date.now() / 1000);

/** UTC day, for the credit meter. */
export const utcDay = (sec: number): string => new Date(sec * 1000).toISOString().slice(0, 10);
