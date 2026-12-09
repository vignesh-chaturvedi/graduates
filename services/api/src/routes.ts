// Public API for the app. Every response is JSON; user traffic never reaches CoinGecko.

import { deletePlayer } from './account';
import { decodeSignature, issueNonce, lockCalls, sessionWallet, signIn, type Purpose } from './auth';
import { leaderboard } from './boards';
import { checkSeal, drip, findSealTransaction } from './chain';
import { PRACTICE_WINDOW_SEC, getClass } from './classes';
import * as db from './db';
import { nowSec, utcDay, type Env } from './env';
import {
  HOUSE_THRESHOLD,
  LEDGER_CLUSTER,
  LEDGER_PROGRAM_ID,
  RULES_VERSION,
  classOpenAt,
  opensAt,
  base58Encode,
  shuffleSeeded,
  streakEndingOn,
  type CurrentClassResponse,
  type PracticeCard,
  type PracticeResponse,
} from './shared';
import { pushSettings, savePushSettings, sendTestPush, unregisterPush } from './push';
import { MainnetUnavailable, refreshSkrName, seekerStatus, verifySeeker } from './seeker';
import { classView, myLock, practiceCard, type PracticeRow } from './views';

const json = (data: unknown, status = 200): Response =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const error = (status: number, code: string, message: string): Response => json({ error: message, code }, status);

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get('content-length') ?? '0') > 16_384) return null;
  try {
    const b = (await request.json()) as unknown;
    return typeof b === 'object' && b !== null && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const SOURCES = {
  attribution: {
    text: 'Powered by CoinGecko API',
    url: 'https://www.coingecko.com/en/api/',
    pools: 'Source: GeckoTerminal',
  },
  labels: 'Survive, Rug, Moon and the House are Graduates rules applied to CoinGecko data.',
  endpoints: [
    {
      endpoint: 'OnchainNewToken stream, launchpad_graduated events',
      usedFor: 'Detecting graduations and the pools they move into',
      shownIn: 'Launchpad and graduation time on every card',
    },
    {
      endpoint: '/onchain/pools/megafilter and /onchain/networks/solana/new_pools',
      usedFor: 'A safety net for graduations the stream missed',
      shownIn: 'Not shown directly',
    },
    {
      endpoint: '/onchain/networks/solana/tokens/multi/{tokens}',
      usedFor: 'Launchpad completion and the destination pool',
      shownIn: 'Graduation time',
    },
    {
      endpoint: '/onchain/networks/solana/pools/multi/{pools}',
      usedFor: 'Price, liquidity, buys, sells, buyers, sellers and unique traders',
      shownIn: 'Card evidence, slate filters and settlement',
    },
    {
      endpoint: '/onchain/networks/solana/tokens/{token}/info',
      usedFor: 'GT Score and sub-scores, holders, top-10 share, developer holding, mint and freeze authority',
      shownIn: 'Card evidence and the House call',
    },
    {
      endpoint: '/onchain/networks/solana/tokens/{token}/top_holders',
      usedFor: "Top-10 holders' unrealized gains",
      shownIn: 'Card evidence',
    },
    {
      endpoint: '/onchain/networks/solana/pools/{pool}/ohlcv/minute',
      usedFor: '5-minute prices from T0 to T0 + 24 h',
      shownIn: 'The outcome and the reveal chart',
    },
    {
      endpoint: '/onchain/networks/solana/pools/{pool}/liquidity_events',
      usedFor: 'Liquidity removals on PumpSwap and Meteora DAMM v2 pools',
      shownIn: 'The outcome and the reveal markers',
    },
  ],
  rules: {
    version: RULES_VERSION,
    houseThreshold: HOUSE_THRESHOLD,
    rug: 'Price falls to 20% of its T0 price or less, or liquidity removals reach 50% of T0 liquidity',
    moon: 'Ends at 2x its T0 price or more',
  },
  ledger: { program: LEDGER_PROGRAM_ID, cluster: LEDGER_CLUSTER },
};

const PURPOSES: Purpose[] = ['signin', 'lock', 'claim'];

export async function handleApi(
  request: Request,
  env: Env,
  url: URL,
  objectsStatus: () => Promise<{ recorder: unknown; pusher: unknown }>,
): Promise<Response> {
  const DB = env.DB;
  const now = nowSec();
  const path = url.pathname;
  const method = request.method;
  const ip = request.headers.get('cf-connecting-ip');

  if (method === 'GET' && path === '/v1/health') {
    const stats = await db.health(DB, now, utcDay(now));
    return json({
      ok: true,
      now: new Date(now * 1000).toISOString(),
      version: env.CF_VERSION_METADATA?.id ?? null,
      ...(await objectsStatus()),
      ...stats,
    });
  }

  if (method === 'GET' && path === '/v1/sources') return json(SOURCES);

  if (method === 'POST' && path === '/v1/auth/nonce') {
    const body = (await readBody(request)) ?? {};
    const purpose = (typeof body.purpose === 'string' ? body.purpose : 'signin') as Purpose;
    if (!PURPOSES.includes(purpose)) return error(400, 'bad_purpose', 'purpose must be signin, lock or claim');
    let wallet: string | null = null;
    if (purpose !== 'signin') {
      wallet = await sessionWallet(DB, request, now);
      if (!wallet) return error(401, 'no_session', 'sign in first');
    }
    const r = await issueNonce(DB, purpose, wallet, now, ip);
    return 'ok' in r ? error(r.status, r.code, r.error) : json(r);
  }

  if (method === 'POST' && path === '/v1/auth/siws') {
    const body = await readBody(request);
    if (!body) return error(400, 'bad_body', 'send a JSON body');
    const r = await signIn(DB, body, now, env.SIGN_IN_DOMAIN || undefined);
    return r.ok ? json(r.session) : error(r.status, r.code, r.error);
  }

  if (method === 'GET' && path === '/v1/class/current') {
    const id = classOpenAt(now);
    const next = { id: id + 1, opensAt: opensAt(id + 1) };
    const cls = id > 0 ? await getClass(DB, id) : null;
    if (!cls || cls.status === 'scheduled') return json({ class: null, next } satisfies CurrentClassResponse);
    const wallet = await sessionWallet(DB, request, now);
    return json({ class: await classView(DB, cls, now, wallet), next } satisfies CurrentClassResponse);
  }

  const classMatch = /^\/v1\/class\/(\d{1,6})(\/lock|\/seal)?$/.exec(path);
  if (classMatch) {
    const id = Number(classMatch[1]);
    const cls = await getClass(DB, id);
    if (!cls || cls.status === 'scheduled') return error(404, 'not_found', 'no such class yet');
    if (method === 'GET' && !classMatch[2]) {
      const wallet = await sessionWallet(DB, request, now);
      return json(await classView(DB, cls, now, wallet));
    }
    if (method === 'POST' && classMatch[2] === '/lock') {
      const wallet = await sessionWallet(DB, request, now);
      if (!wallet) return error(401, 'no_session', 'sign in first');
      const body = await readBody(request);
      if (!body) return error(400, 'bad_body', 'send a JSON body');
      const r = await lockCalls(DB, cls, wallet, body, now);
      return r.ok ? json({ lock: r.lock }) : error(r.status, r.code, r.error);
    }
    if (method === 'POST' && classMatch[2] === '/seal') {
      const wallet = await sessionWallet(DB, request, now);
      if (!wallet) return error(401, 'no_session', 'sign in first');
      const body = (await readBody(request)) ?? {};
      const lock = await DB.prepare(
        `SELECT calls, locked_at, multiplier, lock_hash, seal_sig, sealed_at FROM locks WHERE class_id = ?1 AND wallet = ?2`,
      )
        .bind(id, wallet)
        .first<Parameters<typeof myLock>[0]>();
      if (!lock) return error(409, 'not_locked', 'lock your calls before sealing them');
      if (lock.sealed_at !== null && lock.seal_sig !== null) return json({ lock: myLock(lock) });
      let check: Awaited<ReturnType<typeof checkSeal>>;
      try {
        check = await checkSeal(env, id, wallet, lock.lock_hash);
      } catch {
        return error(503, 'rpc_unavailable', 'Solana devnet could not be reached to check the seal. Try again in a minute.');
      }
      if (check.status === 'pending') return json({ pending: true }, 202);
      if (check.status === 'mismatch') return error(409, 'seal_mismatch', check.reason);
      // The chain says which transaction made the seal; the app's own report is only a fallback.
      const sigBytes = decodeSignature(body.signature);
      const sealSig =
        (await findSealTransaction(env, id, wallet).catch(() => null)) ?? (sigBytes ? base58Encode(sigBytes) : lock.seal_sig);
      await DB.prepare(
        `UPDATE locks SET seal_sig = ?3, seal_cluster = 'devnet', sealed_at = ?4, seal_checked = 1 WHERE class_id = ?1 AND wallet = ?2`,
      )
        .bind(id, wallet, sealSig, check.sealedAt)
        .run();
      return json({ lock: myLock({ ...lock, seal_sig: sealSig, sealed_at: check.sealedAt }) });
    }
  }

  if (method === 'POST' && path === '/v1/drip') {
    const wallet = await sessionWallet(DB, request, now);
    if (!wallet) return error(401, 'no_session', 'sign in first');
    let r: Awaited<ReturnType<typeof drip>>;
    try {
      r = await drip(env, wallet, now, ip);
    } catch {
      return error(503, 'rpc_unavailable', 'Solana devnet could not be reached for the drip. Try again in a minute.');
    }
    return r.ok ? json(r) : error(r.status, r.code, r.error);
  }

  if (method === 'GET' && path === '/v1/practice') return json(await practice(DB, now));

  if (method === 'GET' && path === '/v1/leaderboard') {
    const r = await leaderboard(DB, url, now, await sessionWallet(DB, request, now));
    return 'ok' in r ? error(r.status, r.code, r.error) : json(r);
  }

  if (path === '/v1/push' || path.startsWith('/v1/push/')) {
    const wallet = await sessionWallet(DB, request, now);
    if (!wallet) return error(401, 'no_session', 'sign in first');
    if (method === 'GET' && path === '/v1/push') return json(await pushSettings(DB, wallet));
    if (method === 'DELETE' && path === '/v1/push') return json(await unregisterPush(DB, wallet));
    if (method === 'POST' && (path === '/v1/push/register' || path === '/v1/push/settings')) {
      const body = await readBody(request);
      if (!body) return error(400, 'bad_body', 'send a JSON body');
      const r = await savePushSettings(DB, wallet, body, now, path === '/v1/push/register');
      return r.ok ? json(r.settings) : error(r.status, r.code, r.error);
    }
    if (method === 'POST' && path === '/v1/push/test') {
      const r = await sendTestPush(env, wallet, now);
      return 'ok' in r ? error(r.status, r.code, r.error) : json(r);
    }
    return error(404, 'not_found', 'no such route');
  }

  if (method === 'DELETE' && path === '/v1/me') {
    const wallet = await sessionWallet(DB, request, now);
    if (!wallet) return error(401, 'no_session', 'sign in first');
    return json({ deleted: true, rows: await deletePlayer(DB, wallet) });
  }

  if (method === 'GET' && path === '/v1/me') {
    const wallet = await sessionWallet(DB, request, now);
    if (!wallet) return error(401, 'no_session', 'sign in first');
    // The .skr name is looked up at most once an hour; a mainnet hiccup keeps the stored one.
    await refreshSkrName(env, wallet, now).catch(() => undefined);
    return json(await me(DB, wallet, now));
  }

  if (path === '/v1/seeker' || path === '/v1/seeker/verify') {
    const wallet = await sessionWallet(DB, request, now);
    if (!wallet) return error(401, 'no_session', 'sign in first');
    if (method === 'GET' && path === '/v1/seeker') return json(await seekerStatus(DB, wallet));
    if (method === 'POST' && path === '/v1/seeker/verify') {
      try {
        return json(await verifySeeker(env, wallet, now));
      } catch (e) {
        if (e instanceof MainnetUnavailable) console.error('seeker verify:', e.message);
        return error(503, 'mainnet_unavailable', 'Solana mainnet could not be reached to check your Seeker. Try again in a minute.');
      }
    }
    return error(404, 'not_found', 'no such route');
  }

  return error(404, 'not_found', 'no such route');
}

/** Five settled practice cards from the last 72 hours, with both outcomes in the round when both exist. */
async function practice(DB: D1Database, now: number): Promise<PracticeResponse> {
  const since = now - PRACTICE_WINDOW_SEC;
  const { results } = await DB.prepare(
    `SELECT p.* FROM practice_cards p JOIN graduates g ON g.mint = p.mint
     WHERE p.settled_at >= ?1 AND p.outcome IN ('S', 'R') AND g.hidden = 0
     ORDER BY random() LIMIT 40`,
  )
    .bind(since)
    .all<PracticeRow>();
  const count = await DB.prepare(
    `SELECT COUNT(*) AS n FROM practice_cards p JOIN graduates g ON g.mint = p.mint
     WHERE p.settled_at >= ?1 AND p.outcome IN ('S', 'R') AND g.hidden = 0`,
  )
    .bind(since)
    .first<{ n: number }>();
  const cards = results.map(practiceCard).filter((c): c is PracticeCard => c !== null);
  const survived = cards.filter((c) => c.result.outcome === 'S');
  const rugged = cards.filter((c) => c.result.outcome === 'R');
  const picked: PracticeCard[] = [];
  if (survived.length > 0) picked.push(survived.shift() as PracticeCard);
  if (rugged.length > 0) picked.push(rugged.shift() as PracticeCard);
  for (const c of cards) {
    if (picked.length >= 5) break;
    if (!picked.includes(c)) picked.push(c);
  }
  return { cards: shuffleSeeded(picked, now), available: count?.n ?? 0 };
}

async function me(DB: D1Database, wallet: string, now: number) {
  const totals = await DB.prepare(
    `SELECT COUNT(*) AS classes, COALESCE(SUM(points), 0) AS points, COALESCE(SUM(correct), 0) AS correct,
       COALESCE(SUM(vs_house = 1), 0) AS wins, COALESCE(SUM(vs_house = 0), 0) AS ties, COALESCE(SUM(vs_house = -1), 0) AS losses,
       COALESCE(SUM(perfect), 0) AS perfects
     FROM scores WHERE wallet = ?1`,
  )
    .bind(wallet)
    .first<Record<string, number>>();
  const { results: days } = await DB.prepare(
    `SELECT DISTINCT CAST(locked_at / 86400 AS INTEGER) AS d FROM locks WHERE wallet = ?1 AND locked_at >= ?2`,
  )
    .bind(wallet, now - 60 * 86400)
    .all<{ d: number }>();
  const today = Math.floor(now / 86400);
  const lockDays = days.map((r) => r.d);
  const streak = Math.max(streakEndingOn(today, lockDays), streakEndingOn(today - 1, lockDays));
  const { results: history } = await DB.prepare(
    `SELECT l.class_id AS classId, l.calls, l.locked_at AS lockedAt, l.multiplier, l.seal_sig AS sealSig,
       s.correct, s.house_correct AS houseCorrect, s.vs_house AS vsHouse, s.points
     FROM locks l LEFT JOIN scores s ON s.class_id = l.class_id AND s.wallet = l.wallet
     WHERE l.wallet = ?1 ORDER BY l.class_id DESC LIMIT 30`,
  )
    .bind(wallet)
    .all();
  const player = await DB.prepare(`SELECT created_at, skr_name, sgt_mint FROM players WHERE wallet = ?1`)
    .bind(wallet)
    .first<{ created_at: number; skr_name: string | null; sgt_mint: string | null }>();
  const seekerLeague = await seekerStatus(DB, wallet);
  return {
    wallet,
    since: player?.created_at ?? null,
    skrName: player?.skr_name ?? null,
    seeker: Boolean(player?.sgt_mint),
    seekerLeague,
    streakDays: streak,
    totals: totals ?? {},
    history,
  };
}
