import { handleAdmin } from './admin';
import { pusherStub, recorderStub, type Env } from './env';
import { legalResponse } from './legal-pages';
import { overLimit, tooMany } from './limits';
import { handleApi } from './routes';

export { Pusher } from './pusher';
export { Recorder } from './recorder';

type Stub = ReturnType<typeof recorderStub> | ReturnType<typeof pusherStub>;

/**
 * Reads the website may make from the browser. They are public and need no session; a browser
 * cannot attach a session token cross-origin without a preflight, which this API never answers.
 */
const PUBLIC_READS = new Set(['/v1/class/current', '/v1/leaderboard', '/v1/sources', '/v1/health']);

function withCors(res: Response): Response {
  const out = new Response(res.body, res);
  out.headers.set('access-control-allow-origin', '*');
  return out;
}

async function statusOf(stub: Stub): Promise<unknown> {
  try {
    return await (await stub.fetch('https://object/status')).json();
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/admin/')) return handleAdmin(request, env, url);
    if (url.pathname.startsWith('/v1/')) {
      if (await overLimit(env, request, url.pathname)) {
        const limited = tooMany();
        return request.method === 'GET' && PUBLIC_READS.has(url.pathname) ? withCors(limited) : limited;
      }
      const res = await handleApi(request, env, url, async () => ({
        recorder: await statusOf(recorderStub(env)),
        pusher: await statusOf(pusherStub(env)),
      }));
      return request.method === 'GET' && PUBLIC_READS.has(url.pathname) ? withCors(res) : res;
    }
    if (request.method === 'GET') {
      const page = legalResponse(url.pathname);
      if (page) return page;
    }
    if (request.method === 'GET' && url.pathname === '/') {
      return Response.json({ name: 'graduates-api', health: '/v1/health', sources: '/v1/sources', privacy: '/privacy', terms: '/terms' });
    }
    return Response.json({ error: 'not found', code: 'not_found' }, { status: 404 });
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(Promise.all([syncObject(env, recorderStub(env)), syncObject(env, pusherStub(env))]));
  },
} satisfies ExportedHandler<Env>;

/**
 * Wakes a Durable Object if it was evicted. After a deploy a running object can keep the previous
 * version (it may not restart at all, or restart on the old one), so when it reports a version
 * uploaded before this one it is restarted; the cron repeats this every five minutes until they match.
 */
async function syncObject(env: Env, stub: Stub): Promise<void> {
  await stub.fetch('https://object/kick');
  const mine = env.CF_VERSION_METADATA;
  if (!mine) return;
  const status = (await (await stub.fetch('https://object/status')).json()) as { versionUploadedAt?: string | null };
  const theirs = status.versionUploadedAt ? Date.parse(status.versionUploadedAt) : Number.NaN;
  // An older Recorder build reports no version at all; that counts as behind too.
  if (Number.isNaN(theirs) || theirs < Date.parse(mine.timestamp)) {
    try {
      await stub.fetch('https://object/restart');
    } catch {
      // abort() ends the object in the middle of this request, so the call is expected to fail.
    }
  }
}
