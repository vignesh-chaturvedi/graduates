import * as db from './db';
import { nowSec, utcDay, type Env } from './env';

export { Recorder } from './recorder';

const recorder = (env: Env) => env.RECORDER.get(env.RECORDER.idFromName('recorder'));

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/v1/health') {
      const now = nowSec();
      const status = await (await recorder(env).fetch('https://recorder/status')).json();
      const stats = await db.health(env.DB, now, utcDay(now));
      return Response.json({ ok: true, now: new Date(now * 1000).toISOString(), recorder: status, ...stats });
    }
    if (request.method === 'GET' && url.pathname === '/') {
      return Response.json({ name: 'graduates-api', health: '/v1/health' });
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(recorder(env).fetch('https://recorder/kick'));
  },
} satisfies ExportedHandler<Env>;
