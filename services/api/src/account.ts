// A player's data on the server: deleting all of it on request, and the retention limits the
// privacy policy promises (push records 30 days, IP addresses 7 days).

const PUSH_RECORDS_KEPT_SEC = 30 * 86400;
const IP_KEPT_SEC = 7 * 86400;

/**
 * Deletes everything the server holds about a wallet, in one transaction: push records, scores,
 * locks, drips, nonces, sessions and the player row. Seals on Solana are public and stay there.
 */
export async function deletePlayer(DB: D1Database, wallet: string): Promise<Record<string, number>> {
  const tables = ['push_queue', 'scores', 'locks', 'drips', 'nonces', 'sessions', 'players'] as const;
  const results = await DB.batch(tables.map((t) => DB.prepare(`DELETE FROM ${t} WHERE wallet = ?1`).bind(wallet)));
  return Object.fromEntries(tables.map((t, i) => [t, results[i]?.meta.changes ?? 0]));
}

/** Enforces the retention limits. Cheap enough to run every hour. */
export async function pruneOldData(DB: D1Database, now: number): Promise<Record<string, number>> {
  const [push, drips, nonces, sessions] = await DB.batch([
    DB.prepare(`DELETE FROM push_queue WHERE created_at < ?1`).bind(now - PUSH_RECORDS_KEPT_SEC),
    DB.prepare(`UPDATE drips SET ip = NULL WHERE ip IS NOT NULL AND at < ?1`).bind(now - IP_KEPT_SEC),
    DB.prepare(`DELETE FROM nonces WHERE expires_at < ?1`).bind(now - 86400),
    DB.prepare(`DELETE FROM sessions WHERE expires_at < ?1`).bind(now),
  ]);
  return {
    pushRecords: push?.meta.changes ?? 0,
    dripIps: drips?.meta.changes ?? 0,
    nonces: nonces?.meta.changes ?? 0,
    sessions: sessions?.meta.changes ?? 0,
  };
}
