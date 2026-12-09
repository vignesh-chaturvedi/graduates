import { handleAdmin } from './admin';
import type { Env } from './env';
import { handleApi } from './routes';

export { Recorder } from './recorder';

const recorder = (env: Env) => env.RECORDER.get(env.RECORDER.idFromName('recorder'));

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
    ctx.waitUntil(recorder(env).fetch('https://recorder/kick'));
  },
} satisfies ExportedHandler<Env>;
