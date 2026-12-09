// Operator routes, behind the ADMIN_TOKEN secret: probe CoinGecko through the Worker's key,
// preview or rebuild slates, resettle classes, hide tokens, run jobs on demand, check the
// Solana RPC and restart the Recorder so it picks up changed secrets.

import {
  buildSlate,
  getClass,
  majorClassJob,
  practiceJob,
  settleWindowFor,
  type JobSummary,
} from './classes';
import { chainJob, rpcCheck, sealSweep } from './chain';
import { CgError, CoinGecko } from './coingecko';
import * as db from './db';
import { nowSec, pusherStub, recorderStub, utcDay, type Env } from './env';
import { runPushJobs } from './push';
import { inspectWallet } from './seeker';
import { classOpenAt } from './shared';

const json = (data: unknown, status = 200): Response =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const intParam = (url: URL, key: string): number | undefined => {
  const v = url.searchParams.get(key);
  return v !== null && /^\d+$/.test(v) ? Number(v) : undefined;
};

export async function handleAdmin(request: Request, env: Env, url: URL): Promise<Response> {
  const token = env.ADMIN_TOKEN;
  if (!token || token.length < 32) return json({ error: 'not found' }, 404);
  if (!sameText(request.headers.get('authorization') ?? '', `Bearer ${token}`)) return json({ error: 'unauthorized' }, 401);
  if (!env.COINGECKO_API_KEY) return json({ error: 'COINGECKO_API_KEY is not set' }, 503);

  const cg = new CoinGecko(env.COINGECKO_API_KEY);
  const now = nowSec();
  const path = url.pathname;
  const method = request.method;
  try {
    if (method === 'GET' && path === '/admin/probe') {
      const target = url.searchParams.get('path') ?? '';
      if (!target.startsWith('/onchain/') || target.includes('..')) return json({ error: 'path must start with /onchain/' }, 400);
      const params: Record<string, string> = {};
      for (const [k, v] of url.searchParams) if (k !== 'path') params[k] = v;
      return json(await cg.get('admin_probe', target, params));
    }

    if (method === 'GET' && path === '/admin/rpc') return json(await rpcCheck(env));

    if (method === 'GET' && path === '/admin/seeker/inspect') {
      const wallet = url.searchParams.get('wallet') ?? '';
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return json({ error: 'wallet must be a Solana address' }, 400);
      return json(await inspectWallet(env, wallet));
    }

    if (method === 'POST' && path === '/admin/seeker/release') {
      const mint = url.searchParams.get('mint') ?? '';
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return json({ error: 'mint must be a Solana address' }, 400);
      const r = await env.DB.prepare(
        `UPDATE players SET sgt_mint = NULL, sgt_member = NULL, sgt_verified_at = NULL, sgt_status = 'none' WHERE sgt_mint = ?1`,
      )
        .bind(mint)
        .run();
      return json({ ok: true, released: r.meta.changes });
    }

    const restartMatch = /^\/admin\/(recorder|pusher)\/restart$/.exec(path);
    if (method === 'POST' && restartMatch) {
      const stub = restartMatch[1] === 'pusher' ? pusherStub(env) : recorderStub(env);
      try {
        await stub.fetch('https://object/restart');
      } catch {
        // abort() ends the object in the middle of this request, so the call is expected to fail.
      }
      const status = await (await stub.fetch('https://object/status')).json();
      return json({ ok: true, [restartMatch[1] as string]: status });
    }

    if (method === 'GET' && path === '/admin/slate/preview') {
      const id = intParam(url, 'class') ?? classOpenAt(now) + 1;
      return json(await buildSlate(env, cg, id, now, true, intParam(url, 'at')));
    }

    const classMatch = /^\/admin\/class\/(\d{1,6})\/(rebuild|resettle)$/.exec(path);
    if (method === 'POST' && classMatch) {
      const id = Number(classMatch[1]);
      const cls = await getClass(env.DB, id);
      if (classMatch[2] === 'rebuild') {
        if (cls && cls.status !== 'scheduled' && cls.status !== 'skipped') return json({ error: `class ${id} is ${cls.status}` }, 409);
        await env.DB.batch([
          env.DB.prepare(`DELETE FROM class_cards WHERE class_id = ?1`).bind(id),
          env.DB.prepare(`DELETE FROM classes WHERE id = ?1`).bind(id),
        ]);
        return json(await buildSlate(env, cg, id, now, false));
      }
      if (!cls || cls.status !== 'settled') return json({ error: `class ${id} is not settled` }, 409);
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE class_cards SET p_end = NULL, liq_end = NULL, removed_usd = NULL, outcome = NULL, reason = NULL, moon = NULL,
             min_ratio = NULL, end_ratio = NULL, removed_ratio = NULL, path = NULL WHERE class_id = ?1`,
        ).bind(id),
        env.DB.prepare(`DELETE FROM scores WHERE class_id = ?1`).bind(id),
        env.DB.prepare(
          `UPDATE classes SET status = 'open', settled_at = NULL, attempts = 0, next_attempt_at = NULL, settle_sig = NULL WHERE id = ?1`,
        ).bind(id),
      ]);
      return json({ ok: true, id, status: 'open', note: 'the next tick settles it again' });
    }

    const hideMatch = /^\/admin\/token\/([1-9A-HJ-NP-Za-km-z]{32,44})\/hide$/.exec(path);
    if (method === 'POST' && hideMatch) {
      await env.DB.prepare(`UPDATE graduates SET hidden = 1 WHERE mint = ?1`).bind(hideMatch[1]).run();
      return json({ ok: true, hidden: hideMatch[1] });
    }

    if (method === 'GET' && path === '/admin/evaluate') {
      const mint = url.searchParams.get('mint') ?? '';
      return json(await settleWindowFor(env.DB, cg, mint, intParam(url, 't0'), intParam(url, 't1') ?? now));
    }

    if (method === 'POST' && path === '/admin/jobs/run') {
      const which = url.searchParams.get('job') ?? 'classes';
      let out: JobSummary | null = null;
      if (which === 'classes') out = await majorClassJob(env, cg, now);
      else if (which === 'practice') out = await practiceJob(env, cg, now);
      else if (which === 'chain') out = await chainJob(env, now);
      else if (which === 'seals') out = await sealSweep(env, now);
      else if (which === 'push') out = { job: 'push', ...(await runPushJobs(env, intParam(url, 'at') ?? now)) };
      else return json({ error: 'job must be classes, practice, chain, seals or push' }, 400);
      return json({ ran: out });
    }

    return json({ error: 'no such admin route' }, 404);
  } catch (e) {
    const status = e instanceof CgError ? 502 : 500;
    return json({ error: e instanceof Error ? e.message : String(e) }, status);
  } finally {
    const stmts = cg.drain().map(([endpoint, u]) => db.addUsage(env.DB, utcDay(now), endpoint, u.calls, u.credits));
    if (stmts.length > 0) await env.DB.batch(stmts);
  }
}
