import { DurableObject } from 'cloudflare:workers';
import { pruneOldData } from './account';
import { nowSec, type Env } from './env';
import { runPushJobs } from './push';

const TICK_MS = 30_000;
const PRUNE_EVERY_MS = 3600_000;

/**
 * One instance ("pusher") runs the push queue on its own 30-second alarm, so sending never
 * competes with the Recorder's CoinGecko and devnet work for an invocation's subrequests.
 */
export class Pusher extends DurableObject<Env> {
  private readonly startedAt = Date.now();
  private last: Record<string, unknown> = {};
  private lastWork: Record<string, unknown> | null = null;
  private lastError: string | null = null;
  private lastPruneAt = 0;
  private lastPrune: Record<string, unknown> | null = null;

  async fetch(request: Request): Promise<Response> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 1_000);
    const path = new URL(request.url).pathname;
    if (path === '/kick') return Response.json({ ok: true });
    if (path === '/status') return Response.json(this.status());
    if (path === '/restart') {
      this.ctx.abort('restart requested by an operator');
      return Response.json({ ok: true });
    }
    return new Response('not found', { status: 404 });
  }

  async alarm(): Promise<void> {
    const now = nowSec();
    try {
      this.last = { at: now, ...(await runPushJobs(this.env, now)) };
      if (Object.keys(this.last).length > 1) this.lastWork = this.last;
      this.lastError = null;
      // The retention limits the privacy policy promises, once an hour.
      if (Date.now() - this.lastPruneAt >= PRUNE_EVERY_MS) {
        this.lastPruneAt = Date.now();
        this.lastPrune = { at: now, ...(await pruneOldData(this.env.DB, now)) };
      }
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
    } finally {
      await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
    }
  }

  private status() {
    return {
      version: this.env.CF_VERSION_METADATA?.id ?? null,
      versionUploadedAt: this.env.CF_VERSION_METADATA?.timestamp ?? null,
      upSec: Math.round((Date.now() - this.startedAt) / 1000),
      expoTokenSet: Boolean(this.env.EXPO_ACCESS_TOKEN),
      lastTick: this.last,
      lastWork: this.lastWork,
      lastPrune: this.lastPrune,
      lastError: this.lastError,
    };
  }
}
