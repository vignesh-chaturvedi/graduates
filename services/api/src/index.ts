import { handleAdmin } from './admin';
import { recorderStub as recorder, type Env } from './env';
import { handleApi } from './routes';

export { Recorder } from './recorder';

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/admin/')) return handleAdmin(request, env, url);
    if (url.pathname.startsWith('/v1/')) {
      return handleApi(request, env, url, async () => (await recorder(env).fetch('https://recorder/status')).json());
    }
    if (request.method === 'GET' && url.pathname === '/') {
      return Response.json({ name: 'graduates-api', health: '/v1/health', sources: '/v1/sources' });
    }
    return Response.json({ error: 'not found', code: 'not_found' }, { status: 404 });
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(syncRecorder(env));
  },
} satisfies ExportedHandler<Env>;

/**
 * Wakes the Recorder if it was evicted. A deploy restarts it, but the new instance can come up on
 * the previous version and stay there, so when it reports a version uploaded before this one it
 * is restarted again; the cron repeats this every five minutes until the two match.
 */
async function syncRecorder(env: Env): Promise<void> {
  const stub = recorder(env);
  await stub.fetch('https://recorder/kick');
  const mine = env.CF_VERSION_METADATA;
  if (!mine) return;
  const status = (await (await stub.fetch('https://recorder/status')).json()) as { versionUploadedAt?: string | null };
  const theirs = status.versionUploadedAt ? Date.parse(status.versionUploadedAt) : Number.NaN;
  // An older Recorder build reports no version at all; that counts as behind too.
  if (Number.isNaN(theirs) || theirs < Date.parse(mine.timestamp)) {
    try {
      await stub.fetch('https://recorder/restart');
    } catch {
      // abort() ends the object in the middle of this request, so the call is expected to fail.
    }
  }
}
