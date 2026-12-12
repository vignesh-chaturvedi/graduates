import { DurableObject } from 'cloudflare:workers';
import { CoinGecko, CgError } from './coingecko';
import * as db from './db';
import { nowSec, utcDay, type Env } from './env';
import { chainJob, sealSweep } from './chain';
import { majorClassJob, practiceJob, practiceScanDue, type PracticeSchedule } from './classes';
import { reconcile, snapshotFirstHour } from './jobs';
import { parseStreamMessage } from './parse';

const TICK_MS = 30_000;
const SNAPSHOT_EVERY_MS = 175_000;
const RECONCILE_EVERY_MS = 295_000;
/** No frame for this long means the socket is dead, even if it never closed. */
const STALE_MS = 90_000;
const CHANNEL = JSON.stringify({ channel: 'OnchainNewToken' });
/** After a class job throws, other jobs get the next ticks before it is tried again. */
const CLASS_BACKOFF_MS = 120_000;

/**
 * One instance ("recorder") holds the CoinGecko WebSocket for Solana launchpad graduations
 * and runs a 30-second alarm loop: reconnect when needed, take first-hour snapshots,
 * and reconcile against the pool megafilter every five minutes.
 */
export class Recorder extends DurableObject<Env> {
  private ws: WebSocket | null = null;
  private connecting = false;
  private subscribed = false;
  private failures = 0;
  private lastAttemptAt = 0;
  private connectedAt = 0;
  private lastFrameAt = 0;
  private lastGraduationAt = 0;
  private graduationsSeen = 0;
  private streamMessagesUnbilled = 0;
  private lastSnapshotRun = 0;
  private lastReconcileRun = 0;
  /** Starts with a full scan, so cards an outage left behind are found as soon as the object starts. */
  private readonly practice: PracticeSchedule = { lastRunMs: 0, lastFullMs: 0, more: null };
  private lastError: string | null = null;
  private classBackoffUntil = 0;
  private lastJobs: Record<string, unknown> = {};
  private readonly startedAt = Date.now();

  async fetch(request: Request): Promise<Response> {
    await this.ensureAlarm();
    const path = new URL(request.url).pathname;
    if (path === '/kick') {
      await this.ensureSocket();
      return Response.json({ ok: true });
    }
    if (path === '/status') return Response.json(this.status());
    if (path === '/restart') {
      // A secret change does not restart a running object, so it would keep the old values.
      // abort() drops this instance; the stored alarm or the next request starts a fresh one.
      this.ctx.abort('restart requested by an operator');
      return Response.json({ ok: true });
    }
    return new Response('not found', { status: 404 });
  }

  async alarm(): Promise<void> {
    const now = nowSec();
    const notes: D1PreparedStatement[] = [];
    try {
      await this.ensureSocket();
      const key = this.env.COINGECKO_API_KEY;
      if (!key) {
        this.lastError = 'COINGECKO_API_KEY is not set';
        return;
      }
      const cap = Number(this.env.DAILY_CREDIT_CAP ?? '3000');
      const used = await db.creditsOn(this.env.DB, utcDay(now));
      // Classes keep a 10% reserve above the cap, so a busy recorder never stops a class opening or settling.
      if (used >= cap * 1.1) {
        this.lastError = `daily credit cap reached (${used} of ${cap})`;
        return;
      }
      const cg = new CoinGecko(key);
      try {
        // At most one class job per tick, so a tick stays well inside per-invocation subrequest limits.
        let major = null;
        if (Date.now() >= this.classBackoffUntil) {
          try {
            major = await majorClassJob(this.env, cg, now);
            if (major) this.lastJobs.classes = { at: now, ...major };
          } catch (e) {
            this.classBackoffUntil = Date.now() + CLASS_BACKOFF_MS;
            const message = `class job failed: ${e instanceof Error ? e.message : String(e)}`;
            this.lastJobs.classes = { at: now, error: message };
            notes.push(db.log(this.env.DB, now, 'error', message));
          }
        }
        if (!major && used < cap) {
          let ran = false;
          if (Date.now() - this.lastSnapshotRun >= SNAPSHOT_EVERY_MS) {
            this.lastSnapshotRun = Date.now();
            this.lastJobs.snapshot = { at: now, ...(await snapshotFirstHour(this.env.DB, cg, now)) };
            ran = true;
          }
          if (Date.now() - this.lastReconcileRun >= RECONCILE_EVERY_MS) {
            this.lastReconcileRun = Date.now();
            this.lastJobs.reconcile = { at: now, ...(await reconcile(this.env.DB, cg, now)) };
            notes.push(db.pruneLog(this.env.DB, now - 3 * 86400));
            ran = true;
          }
          const scope = ran ? null : practiceScanDue(this.practice, Date.now());
          if (scope) {
            this.practice.lastRunMs = Date.now();
            if (scope === 'full') this.practice.lastFullMs = this.practice.lastRunMs;
            // Cleared first, so a scan that throws waits for the next interval instead of every tick.
            this.practice.more = null;
            const practice = await practiceJob(this.env, cg, now, scope);
            if (practice) {
              this.practice.more = practice.more ? scope : null;
              this.lastJobs.practice = { at: now, ...practice };
            }
          }
        }
        if (!major) {
          // Devnet only, no CoinGecko credits: the oracle's open_class and settle_class, and when
          // neither is due, seals the app never confirmed.
          try {
            const chain = (await chainJob(this.env, now)) ?? (await sealSweep(this.env, now));
            if (chain) this.lastJobs[chain.job] = { at: now, ...chain };
          } catch (e) {
            this.lastJobs.chain = { at: now, error: e instanceof Error ? e.message : String(e) };
          }
        }
      } catch (e) {
        this.lastError = e instanceof CgError ? e.message : String(e);
        notes.push(db.log(this.env.DB, now, 'error', this.lastError));
      } finally {
        for (const [endpoint, u] of cg.drain()) notes.push(db.addUsage(this.env.DB, utcDay(now), endpoint, u.calls, u.credits));
      }
    } catch (e) {
      this.lastError = String(e);
      notes.push(db.log(this.env.DB, now, 'error', this.lastError));
    } finally {
      if (this.streamMessagesUnbilled > 0) {
        notes.push(db.addUsage(this.env.DB, utcDay(now), 'stream_g4', this.streamMessagesUnbilled, this.streamMessagesUnbilled * 0.1));
        this.streamMessagesUnbilled = 0;
      }
      if (notes.length > 0) {
        try {
          await this.env.DB.batch(notes);
        } catch (e) {
          this.lastError = `could not write usage or log: ${String(e)}`;
        }
      }
      await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
    }
  }

  private async ensureAlarm(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 1_000);
  }

  private async ensureSocket(): Promise<void> {
    if (this.connecting) return;
    if (this.ws && Date.now() - this.lastFrameAt < STALE_MS) return;
    if (this.ws) {
      this.dropSocket('stale: no frames for 90 s');
    }
    const key = this.env.COINGECKO_API_KEY;
    if (!key) return;
    const backoff = Math.min(300_000, 1_000 * 2 ** Math.min(this.failures, 8));
    if (this.failures > 0 && Date.now() - this.lastAttemptAt < backoff) return;

    this.connecting = true;
    this.lastAttemptAt = Date.now();
    try {
      const resp = await fetch('https://stream.coingecko.com/v1', {
        headers: { Upgrade: 'websocket', 'x-cg-pro-api-key': key },
      });
      const ws = resp.webSocket;
      if (!ws) throw new Error(`stream handshake refused with HTTP ${resp.status}`);
      ws.accept();
      ws.addEventListener('message', (ev) => this.onFrame(ev.data));
      ws.addEventListener('close', (ev) => this.onClosed(ws, `closed ${ev.code} ${ev.reason}`.trim()));
      ws.addEventListener('error', () => this.onClosed(ws, 'socket error'));
      this.ws = ws;
      this.subscribed = false;
      this.connectedAt = Date.now();
      this.lastFrameAt = Date.now();
      ws.send(JSON.stringify({ command: 'subscribe', identifier: CHANNEL }));
    } catch (e) {
      this.failures += 1;
      this.lastError = String(e);
    } finally {
      this.connecting = false;
    }
  }

  private onFrame(data: string | ArrayBuffer): void {
    this.lastFrameAt = Date.now();
    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    const msg = parseStreamMessage(text, nowSec());
    if (msg.kind === 'control') {
      if (msg.type === 'confirm_subscription') {
        this.ws?.send(
          JSON.stringify({
            command: 'message',
            identifier: CHANNEL,
            data: JSON.stringify({ network_ids: ['solana'], event_types: ['launchpad_graduated'], action: 'set_filter' }),
          }),
        );
      } else if (msg.type === 'code_2000') {
        this.subscribed = true;
        this.failures = 0;
      } else if (msg.type === 'reject_subscription' || msg.type === 'disconnect') {
        this.lastError = `stream ${msg.type}${msg.detail ? `: ${msg.detail}` : ''}`;
      }
      return;
    }
    if (msg.kind !== 'graduation') return;
    this.streamMessagesUnbilled += 1;
    this.graduationsSeen += 1;
    this.lastGraduationAt = Date.now();
    const now = nowSec();
    db.upsertGraduate(this.env.DB, msg.event, 'stream', now)
      .run()
      .catch((e: unknown) => {
        this.lastError = `could not store graduation: ${String(e)}`;
      });
  }

  private onClosed(ws: WebSocket, reason: string): void {
    if (this.ws !== ws) return;
    const lived = Date.now() - this.connectedAt;
    this.ws = null;
    this.subscribed = false;
    this.lastError = reason;
    if (lived < 60_000) this.failures += 1;
  }

  private dropSocket(reason: string): void {
    const ws = this.ws;
    this.ws = null;
    this.subscribed = false;
    this.lastError = reason;
    try {
      ws?.close(1000, 'reconnecting');
    } catch {
      // already closed
    }
  }

  private status() {
    const ago = (ms: number) => (ms > 0 ? Math.round((Date.now() - ms) / 1000) : null);
    return {
      version: this.env.CF_VERSION_METADATA?.id ?? null,
      versionUploadedAt: this.env.CF_VERSION_METADATA?.timestamp ?? null,
      upSec: Math.round((Date.now() - this.startedAt) / 1000),
      keySet: Boolean(this.env.COINGECKO_API_KEY),
      oracleSet: Boolean(this.env.ORACLE_KEYPAIR),
      rpcSet: Boolean(this.env.SOLANA_RPC_URL),
      connected: this.ws !== null,
      subscribed: this.subscribed,
      connectedForSec: this.ws ? ago(this.connectedAt) : null,
      lastFrameSecAgo: ago(this.lastFrameAt),
      lastGraduationSecAgo: ago(this.lastGraduationAt),
      graduationsSeenSinceWake: this.graduationsSeen,
      failures: this.failures,
      lastError: this.lastError,
      practiceScanSecAgo: ago(this.practice.lastRunMs),
      practiceFullScanSecAgo: ago(this.practice.lastFullMs),
      lastJobs: this.lastJobs,
    };
  }
}
