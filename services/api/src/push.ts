// Push notifications through Expo's push service. Players register an Expo push token with their
// channels, quiet hours and time zone. The Pusher queues one class push when a class opens (with
// the results of the class that opened 24 hours earlier) and the opt-in lock reminder, sends what
// is due in batches of up to 100, delays anything that falls in a player's quiet hours, caps each
// player at three pushes a day, and reads receipts to drop tokens that no longer work.

import type { Failure } from './auth';
import type { Env } from './env';
import {
  DEFAULT_PUSH_CHANNELS,
  DEFAULT_QUIET_FROM,
  DEFAULT_QUIET_TO,
  EARLY_CALL_SEC,
  PUSH_DAILY_CAP,
  channelsText,
  classOpenAt,
  isPushChannel,
  isPushToken,
  isQuietMinutes,
  isScheduledClass,
  isTimeZone,
  locksAt,
  opensAt,
  parseChannels,
  quietDelaySec,
  type PushChannel,
  type PushSettings,
  type PushTestResponse,
} from './shared';

const EXPO_SEND = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
/** Expo takes at most 100 messages a request. */
const SEND_BATCH = 100;
/** Expo advises reading receipts 15 minutes after sending; it keeps them for 24 hours. */
const RECEIPT_AFTER_SEC = 15 * 60;
const RECEIPTS_KEPT_SEC = 24 * 3600;
const RECEIPT_BATCH = 500;
/** At T0 the class push waits up to this long for the class that opened 24 hours earlier to settle. */
const RESULTS_WAIT_SEC = 10 * 60;
/** A class push that could not be queued within this long of T0 is not sent at all. */
const CLASS_PUSH_STALE_SEC = 3 * 3600;
const REMINDER_AFTER_SEC = 6 * 3600;
/** "Once a day": no reminder if the player had one this recently. */
const REMINDER_GAP_SEC = 20 * 3600;
/** A reminder needs at least this long left before the lock to be worth sending. */
const REMINDER_MIN_LEFT_SEC = 30 * 60;
const TEST_GAP_SEC = 30;
const MAX_ATTEMPTS = 5;

/** Placeholders filled when a push is sent, so a push held by quiet hours still reads true. */
const OPEN = '{open}';
const LEFT = '{left}';

const fail = (status: number, code: string, error: string): Failure => ({ ok: false, status, code, error });

// Settings

type PlayerPush = {
  push_token: string | null;
  channels: string | null;
  quiet_from: number | null;
  quiet_to: number | null;
  tz: string | null;
};

const settingsOf = (row: PlayerPush | null): PushSettings => ({
  enabled: Boolean(row?.push_token),
  channels: parseChannels(row?.channels),
  quietFrom: row?.quiet_from ?? DEFAULT_QUIET_FROM,
  quietTo: row?.quiet_to ?? DEFAULT_QUIET_TO,
  timeZone: row?.tz ?? null,
});

export async function pushSettings(DB: D1Database, wallet: string): Promise<PushSettings> {
  const row = await DB.prepare(`SELECT push_token, channels, quiet_from, quiet_to, tz FROM players WHERE wallet = ?1`)
    .bind(wallet)
    .first<PlayerPush>();
  return settingsOf(row);
}

type Prefs = {
  channels: string | null;
  quietFrom: number | null;
  quietTo: number | null;
  tz: string | null;
  tzOffsetMin: number | null;
};

function readPrefs(body: Record<string, unknown>): Prefs | Failure {
  const prefs: Prefs = { channels: null, quietFrom: null, quietTo: null, tz: null, tzOffsetMin: null };
  if (body.channels !== undefined) {
    if (!Array.isArray(body.channels) || !body.channels.every(isPushChannel)) {
      return fail(400, 'bad_channels', 'channels must list classes, reminders or prizes');
    }
    prefs.channels = channelsText(body.channels as PushChannel[]);
  }
  if (body.quietFrom !== undefined || body.quietTo !== undefined) {
    if (!isQuietMinutes(body.quietFrom) || !isQuietMinutes(body.quietTo)) {
      return fail(400, 'bad_quiet_hours', 'quietFrom and quietTo are minutes after local midnight, 0 to 1439');
    }
    prefs.quietFrom = body.quietFrom;
    prefs.quietTo = body.quietTo;
  }
  if (body.timeZone !== undefined) {
    if (!isTimeZone(body.timeZone)) return fail(400, 'bad_time_zone', 'timeZone must be an IANA time zone, such as Asia/Kolkata');
    prefs.tz = body.timeZone;
  }
  if (body.tzOffsetMin !== undefined) {
    const o = body.tzOffsetMin;
    if (typeof o !== 'number' || !Number.isInteger(o) || Math.abs(o) > 14 * 60) {
      return fail(400, 'bad_offset', 'tzOffsetMin is minutes east of UTC');
    }
    prefs.tzOffsetMin = o;
  }
  return prefs;
}

/**
 * Saves a player's push settings; with `token`, also registers the device. A device token belongs
 * to one wallet at a time, so it is taken off any other wallet that registered it.
 */
export async function savePushSettings(
  DB: D1Database,
  wallet: string,
  body: Record<string, unknown>,
  now: number,
  withToken: boolean,
): Promise<{ ok: true; settings: PushSettings } | Failure> {
  const prefs = readPrefs(body);
  if ('ok' in prefs) return prefs;
  const statements: D1PreparedStatement[] = [];
  if (withToken) {
    if (!isPushToken(body.token)) return fail(400, 'bad_token', 'token must be an Expo push token');
    statements.push(
      DB.prepare(`UPDATE players SET push_token = NULL WHERE push_token = ?1 AND wallet <> ?2`).bind(body.token, wallet),
      DB.prepare(`UPDATE players SET push_token = ?2, push_at = ?3 WHERE wallet = ?1`).bind(wallet, body.token, now),
    );
  }
  statements.push(
    DB.prepare(
      `UPDATE players SET channels = COALESCE(?2, channels), quiet_from = COALESCE(?3, quiet_from),
         quiet_to = COALESCE(?4, quiet_to), tz = COALESCE(?5, tz), tz_offset_min = COALESCE(?6, tz_offset_min)
       WHERE wallet = ?1`,
    ).bind(wallet, prefs.channels, prefs.quietFrom, prefs.quietTo, prefs.tz, prefs.tzOffsetMin),
  );
  await DB.batch(statements);
  return { ok: true, settings: await pushSettings(DB, wallet) };
}

/** Turns push off for a player: forgets the token and drops anything still queued. */
export async function unregisterPush(DB: D1Database, wallet: string): Promise<PushSettings> {
  await DB.batch([
    DB.prepare(`UPDATE players SET push_token = NULL WHERE wallet = ?1`).bind(wallet),
    DB.prepare(`UPDATE push_queue SET status = 'skipped', error = 'push turned off' WHERE wallet = ?1 AND status = 'queued'`).bind(
      wallet,
    ),
  ]);
  return pushSettings(DB, wallet);
}

// Expo

type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  data: { url: string; kind: string; ref: number };
  channelId: string;
  priority: 'high';
  sound: 'default';
  ttl: number;
};

type ExpoResult = { status: 'ok'; id?: string } | { status: 'error'; message?: string; details?: { error?: string } };

const expoHeaders = (env: Env): Record<string, string> => ({
  accept: 'application/json',
  'accept-encoding': 'gzip, deflate',
  'content-type': 'application/json',
  ...(env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
});

/** One request to Expo; throws when the whole request fails, so every message can be retried. */
async function expoSend(env: Env, messages: ExpoMessage[]): Promise<ExpoResult[]> {
  const res = await fetch(EXPO_SEND, { method: 'POST', headers: expoHeaders(env), body: JSON.stringify(messages) });
  const json = (await res.json().catch(() => null)) as { data?: unknown; errors?: unknown } | null;
  if (!res.ok || !json || json.errors || !Array.isArray(json.data) || json.data.length !== messages.length) {
    throw new Error(`Expo push failed with HTTP ${res.status}: ${JSON.stringify(json?.errors ?? json).slice(0, 200)}`);
  }
  return json.data as ExpoResult[];
}

async function expoReceipts(env: Env, ids: string[]): Promise<Record<string, ExpoResult>> {
  const res = await fetch(EXPO_RECEIPTS, { method: 'POST', headers: expoHeaders(env), body: JSON.stringify({ ids }) });
  const json = (await res.json().catch(() => null)) as { data?: unknown; errors?: unknown } | null;
  if (!res.ok || !json || json.errors || typeof json.data !== 'object' || json.data === null) {
    throw new Error(`Expo receipts failed with HTTP ${res.status}: ${JSON.stringify(json?.errors ?? json).slice(0, 200)}`);
  }
  return json.data as Record<string, ExpoResult>;
}

const resultError = (r: ExpoResult): string | null =>
  r.status === 'ok' ? null : (r.details?.error ?? r.message ?? 'error').slice(0, 200);

// The queue

type Update = {
  id: number;
  status: string;
  error?: string | null;
  sentAt?: number;
  token?: string;
  ticket?: string | null;
  dueAt?: number;
  attempts?: number;
  receiptAt?: number;
};

/** Applies many row updates in one statement; fields left out keep their values. */
function applyUpdates(DB: D1Database, updates: Update[]): D1PreparedStatement {
  return DB.prepare(
    `UPDATE push_queue SET
       status = json_extract(u.value, '$.status'),
       error = CASE WHEN json_type(u.value, '$.error') IS NULL THEN push_queue.error ELSE json_extract(u.value, '$.error') END,
       sent_at = COALESCE(json_extract(u.value, '$.sentAt'), push_queue.sent_at),
       token = COALESCE(json_extract(u.value, '$.token'), push_queue.token),
       ticket = COALESCE(json_extract(u.value, '$.ticket'), push_queue.ticket),
       due_at = COALESCE(json_extract(u.value, '$.dueAt'), push_queue.due_at),
       attempts = COALESCE(json_extract(u.value, '$.attempts'), push_queue.attempts),
       receipt_at = COALESCE(json_extract(u.value, '$.receiptAt'), push_queue.receipt_at)
     FROM json_each(?1) AS u
     WHERE push_queue.id = json_extract(u.value, '$.id')`,
  ).bind(JSON.stringify(updates));
}

/** Clears tokens Expo reports as no longer registered, if the player has not registered a new one since. */
function dropTokens(DB: D1Database, pairs: { wallet: string; token: string }[]): D1PreparedStatement {
  return DB.prepare(
    `UPDATE players SET push_token = NULL
     WHERE EXISTS (SELECT 1 FROM json_each(?1) AS d
                   WHERE json_extract(d.value, '$.wallet') = players.wallet AND json_extract(d.value, '$.token') = players.push_token)`,
  ).bind(JSON.stringify(pairs));
}

const channelOn = (channel: PushChannel): string =>
  `instr(',' || COALESCE(p.channels, '${channelsText(DEFAULT_PUSH_CHANNELS)}') || ',', ',${channel},') > 0`;

const houseText = `CASE WHEN s.vs_house > 0 THEN 'you beat the House' WHEN s.vs_house < 0 THEN 'the House did better' ELSE 'level with the House' END`;
const resultText = `s.correct || ' of 5 right, ' || ${houseText} || ', ' || s.points || ' points.'`;

type ClassPushRow = {
  id: number;
  status: string;
  opens_at: number;
  locks_at: number;
  push_queued_at: number | null;
  reminder_queued_at: number | null;
};

/**
 * Queues the pushes due for the class taking calls: when it opens, one push with the results of the
 * class that opened 24 hours earlier; six hours in, the reminder for players who turned it on and
 * have not locked. Each player gets each push once.
 */
export async function queuePushes(DB: D1Database, now: number): Promise<Record<string, unknown> | null> {
  const id = classOpenAt(now);
  if (id < 1) return null;
  const cls = await DB.prepare(
    `SELECT id, status, opens_at, locks_at, push_queued_at, reminder_queued_at FROM classes WHERE id = ?1`,
  )
    .bind(id)
    .first<ClassPushRow>();
  if (!cls || !isScheduledClass(cls.id, cls.opens_at)) return null;
  const out: Record<string, unknown> = {};

  if (cls.push_queued_at === null && cls.status !== 'scheduled') {
    const stale = now - cls.opens_at > CLASS_PUSH_STALE_SEC;
    const prior =
      id > 2
        ? await DB.prepare(`SELECT id, status FROM classes WHERE id = ?1`).bind(id - 2).first<{ id: number; status: string }>()
        : null;
    const resultsReady = prior?.status === 'settled';
    const waitForResults = prior?.status === 'open' && now < cls.opens_at + RESULTS_WAIT_SEC;
    if (!waitForResults) {
      const stmts: D1PreparedStatement[] = [];
      if (!stale && cls.status === 'open') {
        stmts.push(
          DB.prepare(
            `INSERT OR IGNORE INTO push_queue (wallet, kind, ref, title, body, url, channel, created_at, due_at, expires_at)
             SELECT p.wallet, 'class', ?1, ?2,
               CASE WHEN s.wallet IS NULL THEN ?3 ELSE ?5 || ${resultText} || ' ${OPEN}' END,
               '/class/current', 'classes', ?6, ?6, ?7
             FROM players p LEFT JOIN scores s ON s.class_id = ?4 AND s.wallet = p.wallet
             WHERE p.push_token IS NOT NULL AND p.deleted_at IS NULL AND ${channelOn('classes')}`,
          ).bind(
            id,
            `Class ${id} is open`,
            `Five new graduates to call Survive or Rug. ${OPEN}`,
            resultsReady ? id - 2 : -1,
            `Class ${id - 2}: `,
            now,
            cls.locks_at,
          ),
        );
      } else if (!stale && cls.status === 'skipped' && resultsReady) {
        stmts.push(
          DB.prepare(
            `INSERT OR IGNORE INTO push_queue (wallet, kind, ref, title, body, url, channel, created_at, due_at, expires_at)
             SELECT p.wallet, 'results', ?1, ?2, ${resultText}, ?5, 'classes', ?3, ?3, ?4
             FROM players p JOIN scores s ON s.class_id = ?1 AND s.wallet = p.wallet
             WHERE p.push_token IS NOT NULL AND p.deleted_at IS NULL AND ${channelOn('classes')}`,
          ).bind(id - 2, `Class ${id - 2} results`, now, cls.locks_at, `/class/${id - 2}`),
        );
      }
      stmts.push(DB.prepare(`UPDATE classes SET push_queued_at = ?2 WHERE id = ?1`).bind(id, now));
      const results = await DB.batch(stmts);
      out.classPush = { id, results: resultsReady ? id - 2 : null, queued: stmts.length > 1 ? results[0]?.meta.changes ?? 0 : 0 };
    }
  }

  const left = cls.locks_at - now;
  if (cls.status === 'open' && cls.reminder_queued_at === null && now >= cls.opens_at + REMINDER_AFTER_SEC) {
    const stmts: D1PreparedStatement[] = [];
    if (left >= REMINDER_MIN_LEFT_SEC) {
      stmts.push(
        DB.prepare(
          `INSERT OR IGNORE INTO push_queue (wallet, kind, ref, title, body, url, channel, created_at, due_at, expires_at)
           SELECT p.wallet, 'reminder', ?1, ?2, ?3, ?7, 'reminders', ?4, ?4, ?5
           FROM players p
           WHERE p.push_token IS NOT NULL AND p.deleted_at IS NULL AND ${channelOn('reminders')}
             AND NOT EXISTS (SELECT 1 FROM locks l WHERE l.class_id = ?1 AND l.wallet = p.wallet)
             AND NOT EXISTS (SELECT 1 FROM push_queue q WHERE q.wallet = p.wallet AND q.kind = 'reminder' AND q.created_at > ?4 - ?6)`,
        ).bind(
          id,
          `Class ${id} locks in ${LEFT}`,
          'Five graduates are waiting for your calls.',
          now,
          cls.locks_at - 15 * 60,
          REMINDER_GAP_SEC,
          `/class/${id}`,
        ),
      );
    }
    stmts.push(DB.prepare(`UPDATE classes SET reminder_queued_at = ?2 WHERE id = ?1`).bind(id, now));
    const results = await DB.batch(stmts);
    out.reminder = { id, queued: stmts.length > 1 ? results[0]?.meta.changes ?? 0 : 0 };
  }
  return Object.keys(out).length > 0 ? out : null;
}

type DueRow = {
  id: number;
  wallet: string;
  kind: string;
  ref: number;
  title: string;
  body: string;
  url: string;
  channel: string;
  expires_at: number;
  attempts: number;
  push_token: string | null;
  channels: string | null;
  quiet_from: number | null;
  quiet_to: number | null;
  tz: string | null;
  tz_offset_min: number | null;
};

export function fillPushText(text: string, classId: number, now: number): string {
  if (!text.includes(OPEN) && !text.includes(LEFT)) return text;
  const hours = Math.max(1, Math.round(Math.max(0, locksAt(classId) - now) / 3600));
  const left = `${hours} hour${hours === 1 ? '' : 's'}`;
  const open =
    now < opensAt(classId) + EARLY_CALL_SEC ? 'Call it in the first 30 minutes for x1.5.' : `It takes calls for another ${left}.`;
  return text.replaceAll(OPEN, open).replaceAll(LEFT, left);
}

const messageFor = (r: DueRow, token: string, now: number): ExpoMessage => ({
  to: token,
  title: fillPushText(r.title, r.ref, now),
  body: fillPushText(r.body, r.ref, now),
  data: { url: r.url, kind: r.kind, ref: r.ref },
  channelId: r.channel,
  priority: 'high',
  sound: 'default',
  ttl: Math.max(60, r.expires_at - now),
});

/** Sends what is due, at most 100 messages in one request. */
export async function sendDuePushes(env: Env, now: number): Promise<Record<string, number> | null> {
  const DB = env.DB;
  const { results: due } = await DB.prepare(
    `SELECT q.id, q.wallet, q.kind, q.ref, q.title, q.body, q.url, q.channel, q.expires_at, q.attempts,
       p.push_token, p.channels, p.quiet_from, p.quiet_to, p.tz, p.tz_offset_min
     FROM push_queue q JOIN players p ON p.wallet = q.wallet
     WHERE q.status = 'queued' AND q.due_at <= ?1
     ORDER BY q.due_at, q.id LIMIT ?2`,
  )
    .bind(now, SEND_BATCH)
    .all<DueRow>();
  if (due.length === 0) return null;

  const wallets = [...new Set(due.map((r) => r.wallet))];
  const { results: recent } = await DB.prepare(
    `SELECT wallet, COUNT(*) AS n FROM push_queue
     WHERE wallet IN (SELECT value FROM json_each(?1)) AND sent_at >= ?2 AND kind <> 'test' AND status IN ('sent', 'ok')
     GROUP BY wallet`,
  )
    .bind(JSON.stringify(wallets), now - 86400)
    .all<{ wallet: string; n: number }>();
  const sentToday = new Map(recent.map((r) => [r.wallet, r.n]));
  const reminderClasses = [...new Set(due.filter((r) => r.kind === 'reminder').map((r) => r.ref))];
  const locked = new Set<string>();
  if (reminderClasses.length > 0) {
    const { results } = await DB.prepare(
      `SELECT class_id, wallet FROM locks
       WHERE class_id IN (SELECT value FROM json_each(?1)) AND wallet IN (SELECT value FROM json_each(?2))`,
    )
      .bind(JSON.stringify(reminderClasses), JSON.stringify(wallets))
      .all<{ class_id: number; wallet: string }>();
    for (const l of results) locked.add(`${l.class_id}:${l.wallet}`);
  }

  const updates: Update[] = [];
  const toSend: { row: DueRow; token: string }[] = [];
  for (const r of due) {
    const test = r.kind === 'test';
    if (now > r.expires_at) {
      updates.push({ id: r.id, status: 'expired' });
      continue;
    }
    if (!r.push_token) {
      updates.push({ id: r.id, status: 'skipped', error: 'no push token' });
      continue;
    }
    if (!test && !parseChannels(r.channels).includes(r.channel as PushChannel)) {
      updates.push({ id: r.id, status: 'skipped', error: 'channel turned off' });
      continue;
    }
    if (r.kind === 'reminder' && locked.has(`${r.ref}:${r.wallet}`)) {
      updates.push({ id: r.id, status: 'skipped', error: 'already locked' });
      continue;
    }
    if (!test) {
      const wait = quietDelaySec(now, r.quiet_from ?? DEFAULT_QUIET_FROM, r.quiet_to ?? DEFAULT_QUIET_TO, r.tz, r.tz_offset_min);
      if (wait > 0) {
        updates.push(
          now + wait > r.expires_at
            ? { id: r.id, status: 'expired', error: 'quiet hours last past its expiry' }
            : { id: r.id, status: 'queued', dueAt: now + wait },
        );
        continue;
      }
      const n = sentToday.get(r.wallet) ?? 0;
      if (n >= PUSH_DAILY_CAP) {
        updates.push({ id: r.id, status: 'skipped', error: 'daily cap' });
        continue;
      }
      sentToday.set(r.wallet, n + 1);
    }
    toSend.push({ row: r, token: r.push_token });
  }

  const dead: { wallet: string; token: string }[] = [];
  let sent = 0;
  let failed = 0;
  if (toSend.length > 0) {
    try {
      const results = await expoSend(env, toSend.map(({ row, token }) => messageFor(row, token, now)));
      toSend.forEach(({ row, token }, i) => {
        const r = results[i] as ExpoResult;
        const err = resultError(r);
        if (err === null) sent += 1;
        else failed += 1;
        if (err === 'DeviceNotRegistered') dead.push({ wallet: row.wallet, token });
        updates.push({
          id: row.id,
          status: err === null ? 'sent' : 'error',
          error: err,
          sentAt: now,
          token,
          ticket: r.status === 'ok' ? (r.id ?? null) : null,
        });
      });
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 200);
      for (const { row } of toSend) {
        const attempts = row.attempts + 1;
        updates.push(
          attempts >= MAX_ATTEMPTS
            ? { id: row.id, status: 'error', error: message, attempts }
            : { id: row.id, status: 'queued', error: message, attempts, dueAt: now + 60 * attempts },
        );
      }
      failed = toSend.length;
    }
  }
  const stmts = [applyUpdates(DB, updates)];
  if (dead.length > 0) stmts.push(dropTokens(DB, dead));
  await DB.batch(stmts);
  const count = (status: string) => updates.filter((u) => u.status === status).length;
  return {
    due: due.length,
    sent,
    failed,
    deferred: updates.filter((u) => u.status === 'queued' && u.dueAt !== undefined && u.attempts === undefined).length,
    skipped: count('skipped'),
    expired: count('expired'),
  };
}

/** Reads receipts for pushes sent at least 15 minutes ago and drops tokens that no longer work. */
export async function checkReceipts(env: Env, now: number): Promise<Record<string, number> | null> {
  const DB = env.DB;
  const { results: rows } = await DB.prepare(
    `SELECT id, wallet, token, ticket, sent_at FROM push_queue
     WHERE status = 'sent' AND ticket IS NOT NULL AND sent_at <= ?1 AND (receipt_at IS NULL OR receipt_at <= ?1)
     ORDER BY sent_at LIMIT ?2`,
  )
    .bind(now - RECEIPT_AFTER_SEC, RECEIPT_BATCH)
    .all<{ id: number; wallet: string; token: string; ticket: string; sent_at: number }>();
  if (rows.length === 0) return null;
  const receipts = await expoReceipts(env, rows.map((r) => r.ticket));
  const updates: Update[] = [];
  const dead: { wallet: string; token: string }[] = [];
  for (const r of rows) {
    const receipt = receipts[r.ticket];
    if (!receipt) {
      updates.push(
        now - r.sent_at > RECEIPTS_KEPT_SEC ? { id: r.id, status: 'no_receipt', receiptAt: now } : { id: r.id, status: 'sent', receiptAt: now },
      );
      continue;
    }
    const err = resultError(receipt);
    if (err === 'DeviceNotRegistered') dead.push({ wallet: r.wallet, token: r.token });
    updates.push({ id: r.id, status: err === null ? 'ok' : 'error', error: err, receiptAt: now });
  }
  const stmts = [applyUpdates(DB, updates)];
  if (dead.length > 0) stmts.push(dropTokens(DB, dead));
  await DB.batch(stmts);
  return {
    checked: rows.length,
    ok: updates.filter((u) => u.status === 'ok').length,
    errors: updates.filter((u) => u.status === 'error').length,
    droppedTokens: dead.length,
  };
}

/** One Pusher tick: queue, send, then receipts. A failing step does not stop the others. */
export async function runPushJobs(env: Env, now: number): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const step = async (name: string, job: () => Promise<unknown>) => {
    try {
      const r = await job();
      if (r) out[name] = r;
    } catch (e) {
      out[name] = { error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    }
  };
  await step('queue', () => queuePushes(env.DB, now));
  await step('send', () => sendDuePushes(env, now));
  await step('receipts', () => checkReceipts(env, now));
  return out;
}

/**
 * A test push, sent at once: it opens the latest settled class the player locked, else the latest
 * settled class, else the Class tab.
 */
export async function sendTestPush(env: Env, wallet: string, now: number): Promise<PushTestResponse | Failure> {
  const DB = env.DB;
  const player = await DB.prepare(`SELECT push_token FROM players WHERE wallet = ?1`).bind(wallet).first<{ push_token: string | null }>();
  if (!player?.push_token) return fail(409, 'push_off', 'turn on notifications first');
  const last = await DB.prepare(`SELECT MAX(created_at) AS at FROM push_queue WHERE wallet = ?1 AND kind = 'test'`)
    .bind(wallet)
    .first<{ at: number | null }>();
  if (last?.at && now - last.at < TEST_GAP_SEC) return fail(429, 'rate_limited', 'wait a few seconds between test pushes');
  const target = await DB.prepare(
    `SELECT c.id, c.opens_at FROM classes c
     WHERE c.status = 'settled'
     ORDER BY EXISTS (SELECT 1 FROM locks l WHERE l.class_id = c.id AND l.wallet = ?1) DESC, c.id DESC LIMIT 20`,
  )
    .bind(wallet)
    .all<{ id: number; opens_at: number }>();
  const reveal = target.results.find((c) => isScheduledClass(c.id, c.opens_at)) ?? target.results[0];
  const url = reveal ? `/reveal/${reveal.id}` : '/class/current';
  const row: DueRow = {
    id: 0,
    wallet,
    kind: 'test',
    ref: now,
    title: 'Graduates test push',
    body: reveal ? `Notifications work. Tap to open class ${reveal.id}'s results.` : 'Notifications work. Tap to open the Class tab.',
    url,
    channel: 'general',
    expires_at: now + 600,
    attempts: 0,
    push_token: player.push_token,
    channels: null,
    quiet_from: null,
    quiet_to: null,
    tz: null,
    tz_offset_min: null,
  };
  let error: string | null = null;
  let ticket: string | null = null;
  try {
    const [result] = await expoSend(env, [messageFor(row, player.push_token, now)]);
    error = result ? resultError(result) : 'no ticket';
    ticket = result?.status === 'ok' ? (result.id ?? null) : null;
  } catch (e) {
    error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  }
  const stmts = [
    DB.prepare(
      `INSERT INTO push_queue (wallet, kind, ref, title, body, url, channel, created_at, due_at, expires_at, status, sent_at, token, ticket, error)
       VALUES (?1, 'test', ?2, ?3, ?4, ?5, 'general', ?2, ?2, ?6, ?7, ?2, ?8, ?9, ?10)`,
    ).bind(wallet, now, row.title, row.body, url, row.expires_at, error === null ? 'sent' : 'error', player.push_token, ticket, error),
  ];
  if (error === 'DeviceNotRegistered') stmts.push(dropTokens(DB, [{ wallet, token: player.push_token }]));
  await DB.batch(stmts);
  return error === null ? { sent: true, url } : { sent: false, url, error };
}
