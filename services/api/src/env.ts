import type { Pusher } from './pusher';
import type { Recorder } from './recorder';

export interface Env {
  DB: D1Database;
  RECORDER: DurableObjectNamespace<Recorder>;
  PUSHER: DurableObjectNamespace<Pusher>;
  /** Set with `wrangler secret put COINGECKO_API_KEY`. Never commit it. */
  COINGECKO_API_KEY?: string;
  DAILY_CREDIT_CAP?: string;
  /** Bearer token for /admin routes; set with `wrangler secret put ADMIN_TOKEN` (at least 32 characters). */
  ADMIN_TOKEN?: string;
  /** The ledger oracle's keypair as a JSON array of 64 bytes; set with `wrangler secret put ORACLE_KEYPAIR`. */
  ORACLE_KEYPAIR?: string;
  /**
   * Devnet RPC for the ledger program, with its key; set with `wrangler secret put SOLANA_RPC_URL`.
   * Defaults to the public endpoint, which refuses Workers. Restart the Recorder after changing it.
   */
  SOLANA_RPC_URL?: string;
  /** Keyed mainnet RPC for Seeker Genesis Tokens and .skr names; set with `wrangler secret put MAINNET_RPC_URL`. */
  MAINNET_RPC_URL?: string;
  /** Overrides the domain expected in sign-in messages (default "graduates"). */
  SIGN_IN_DOMAIN?: string;
  /** An Expo access token, needed once enhanced push security is on for the project. */
  EXPO_ACCESS_TOKEN?: string;
  /** This Worker version's id and upload time. */
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  /** Per-IP request budgets (src/limits.ts): ordinary reads, heavy reads and writes. */
  RATE_READ?: RateLimit;
  RATE_HEAVY?: RateLimit;
  RATE_WRITE?: RateLimit;
}

/** The single Recorder Durable Object. */
export const recorderStub = (env: Env) => env.RECORDER.get(env.RECORDER.idFromName('recorder'));
/** The single Pusher Durable Object. */
export const pusherStub = (env: Env) => env.PUSHER.get(env.PUSHER.idFromName('pusher'));

export const nowSec = (): number => Math.floor(Date.now() / 1000);

/** UTC day, for the credit meter. */
export const utcDay = (sec: number): string => new Date(sec * 1000).toISOString().slice(0, 10);
