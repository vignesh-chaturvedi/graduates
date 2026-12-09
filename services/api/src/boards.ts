// Boards: the global league (any wallet) and the Seeker league (a verified Seeker Genesis Token,
// one entry per token) ranked by class, by week (Monday 00:00 UTC to the next Monday; a class counts
// in the week it opens) and over Season 1. Pre-season classes have their own class boards but count
// toward neither a week nor the season. Test classes, which do not keep the schedule, never count.
// In the Seeker league a class counts only if the player locked it while their claim on the token
// stood, so moving a token to another wallet cannot carry results that were already known.

import type { Failure } from './auth';
import {
  CLASS_EVERY_SEC,
  CLASS_ONE_OPENS_AT,
  SEASON_ONE_FIRST_CLASS,
  SEASON_ONE_FIRST_WEEK,
  assignRanks,
  weekStart,
  type BoardPeriod,
  type BoardRow,
  type League,
  type LeaderboardResponse,
} from './shared';
import { classStatus } from './views';
import type { ClassRow } from './classes';

/** Rows returned; the signed-in player's own row comes back separately wherever they rank. */
const BOARD_ROWS = 100;
const WEEK = 7 * 86400;
const SCHEDULED = `c.opens_at = ${CLASS_ONE_OPENS_AT} + (c.id - 1) * ${CLASS_EVERY_SEC}`;

const fail = (status: number, code: string, error: string): Failure => ({ ok: false, status, code, error });

type Aggregate = {
  wallet: string;
  points: number;
  correct: number;
  classes: number;
  beat: number;
  perfects: number;
  skr_name: string | null;
  sgt_mint: string | null;
};

const toRows = (sorted: Aggregate[]): BoardRow[] =>
  assignRanks(
    sorted.map((r) => ({
      wallet: r.wallet,
      name: r.skr_name,
      seeker: r.sgt_mint !== null,
      points: r.points,
      classes: r.classes,
      correct: r.correct,
      beatHouse: r.beat,
      perfects: r.perfects,
    })),
  );

const intParam = (url: URL, key: string): number | null => {
  const v = url.searchParams.get(key);
  return v !== null && /^\d{1,12}$/.test(v) ? Number(v) : null;
};

export async function leaderboard(
  DB: D1Database,
  url: URL,
  now: number,
  wallet: string | null,
): Promise<LeaderboardResponse | Failure> {
  const league = (url.searchParams.get('league') ?? 'global') as League;
  const period = (url.searchParams.get('period') ?? 'week') as BoardPeriod;
  if (league !== 'global' && league !== 'seeker') return fail(400, 'bad_league', 'league must be global or seeker');
  if (period !== 'class' && period !== 'week' && period !== 'all') return fail(400, 'bad_period', 'period must be class, week or all');
  const seekerOnly = league === 'seeker' ? 'AND p.sgt_mint IS NOT NULL AND l.locked_at >= p.sgt_verified_at' : '';

  const base: LeaderboardResponse = {
    league,
    period,
    season: 1,
    classId: null,
    classStatus: null,
    settlesAt: null,
    weekStart: null,
    weekEnd: null,
    classesCounted: 0,
    players: 0,
    rows: [],
    me: null,
    prev: null,
    next: null,
  };
  let ranked: BoardRow[] = [];

  if (period === 'class') {
    const asked = intParam(url, 'class');
    const cls = await DB.prepare(
      asked !== null
        ? `SELECT * FROM classes c WHERE c.id = ?1 AND ${SCHEDULED}`
        : `SELECT * FROM classes c WHERE c.status = 'settled' AND ${SCHEDULED} ORDER BY c.id DESC LIMIT 1`,
    )
      .bind(...(asked !== null ? [asked] : []))
      .first<ClassRow>();
    if (!cls) {
      if (asked !== null) return fail(404, 'not_found', 'no such class');
      return base;
    }
    const around = await DB.prepare(
      `SELECT (SELECT MAX(c.id) FROM classes c WHERE c.id < ?1 AND c.status = 'settled' AND ${SCHEDULED}) AS prev,
              (SELECT MIN(c.id) FROM classes c WHERE c.id > ?1 AND c.status = 'settled' AND ${SCHEDULED}) AS next`,
    )
      .bind(cls.id)
      .first<{ prev: number | null; next: number | null }>();
    Object.assign(base, {
      classId: cls.id,
      classStatus: classStatus(cls, now),
      settlesAt: cls.settles_at,
      classesCounted: cls.status === 'settled' ? 1 : 0,
      prev: around?.prev ?? null,
      next: around?.next ?? null,
    });
    if (cls.status === 'settled') {
      const { results } = await DB.prepare(
        `SELECT s.wallet, s.points, s.correct, 1 AS classes, (s.vs_house = 1) AS beat, s.perfect AS perfects, p.skr_name, p.sgt_mint
         FROM scores s JOIN players p ON p.wallet = s.wallet
         LEFT JOIN locks l ON l.class_id = s.class_id AND l.wallet = s.wallet
         WHERE s.class_id = ?1 AND p.deleted_at IS NULL ${seekerOnly}
         ORDER BY s.points DESC, s.correct DESC, l.locked_at ASC, s.wallet ASC`,
      )
        .bind(cls.id)
        .all<Aggregate>();
      ranked = toRows(results);
    }
  } else {
    let from = SEASON_ONE_FIRST_WEEK;
    let to = Number.MAX_SAFE_INTEGER;
    if (period === 'week') {
      const thisWeek = Math.max(SEASON_ONE_FIRST_WEEK, weekStart(now));
      const asked = intParam(url, 'week');
      if (asked !== null && (weekStart(asked) !== asked || asked < SEASON_ONE_FIRST_WEEK || asked > thisWeek)) {
        return fail(400, 'bad_week', 'week must be the Monday 00:00 UTC that starts a week of Season 1');
      }
      from = asked ?? thisWeek;
      to = from + WEEK;
      Object.assign(base, {
        weekStart: from,
        weekEnd: to,
        prev: from - WEEK >= SEASON_ONE_FIRST_WEEK ? from - WEEK : null,
        next: from + WEEK <= thisWeek ? from + WEEK : null,
      });
    }
    const counted = await DB.prepare(
      `SELECT COUNT(*) AS n FROM classes c
       WHERE c.status = 'settled' AND c.id >= ?1 AND ${SCHEDULED} AND c.opens_at >= ?2 AND c.opens_at < ?3`,
    )
      .bind(SEASON_ONE_FIRST_CLASS, from, to)
      .first<{ n: number }>();
    base.classesCounted = counted?.n ?? 0;
    const { results } = await DB.prepare(
      `SELECT s.wallet, SUM(s.points) AS points, SUM(s.correct) AS correct, COUNT(*) AS classes,
         SUM(s.vs_house = 1) AS beat, SUM(s.perfect) AS perfects, p.skr_name, p.sgt_mint
       FROM scores s JOIN classes c ON c.id = s.class_id JOIN players p ON p.wallet = s.wallet
       JOIN locks l ON l.class_id = s.class_id AND l.wallet = s.wallet
       WHERE c.id >= ?1 AND ${SCHEDULED} AND c.opens_at >= ?2 AND c.opens_at < ?3 AND p.deleted_at IS NULL ${seekerOnly}
       GROUP BY s.wallet
       ORDER BY points DESC, correct DESC, beat DESC, s.wallet ASC`,
    )
      .bind(SEASON_ONE_FIRST_CLASS, from, to)
      .all<Aggregate>();
    ranked = toRows(results);
  }

  base.players = ranked.length;
  base.rows = ranked.slice(0, BOARD_ROWS);
  base.me = wallet ? (ranked.find((r) => r.wallet === wallet) ?? null) : null;
  return base;
}
