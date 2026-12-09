// The Seeker league's checks on Solana mainnet, made only here on the server: which Seeker Genesis
// Token a signed-in wallet holds, and the wallet's primary .skr name.
//
// A Genesis Token is a one-of-one Token-2022 NFT minted per Seeker, so the wallet holding it now is
// its holder. One league entry per token: players.sgt_mint is unique, and when the token turns up in
// another wallet that claims it, the claim moves there. A class counts in the Seeker league only if
// the player locked it while their claim stood (see boards.ts), so moving a token between wallets
// cannot pick the better wallet after the fact.

import { getPrimarySkrDomain } from '@solana-mobile/skr-domain';
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token';
import { address, createSolanaRpc } from '@solana/kit';
import type { Env } from './env';
import type { SeekerStatus } from './shared';

const MAINNET_GENESIS_HASH = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
/** .skr names change rarely; a lookup, found or not, is kept this long. */
export const NAME_CACHE_SEC = 3600;
/** A player can re-check their Genesis Token this often; sooner, the stored result is returned. */
const CHECK_GAP_SEC = 15;

/** Mainnet cannot be reached or is not configured. Callers answer 503, never "no Seeker". */
export class MainnetUnavailable extends Error {}

type MainnetRpc = ReturnType<typeof createSolanaRpc>;
const clients = new Map<string, MainnetRpc>();
const checkedUrls = new Set<string>();

/** The mainnet client, after checking once per URL that it really is mainnet. */
export async function mainnetRpc(env: Env): Promise<MainnetRpc> {
  const url = env.MAINNET_RPC_URL;
  if (!url) throw new MainnetUnavailable('MAINNET_RPC_URL is not set');
  let rpc = clients.get(url);
  if (!rpc) {
    rpc = createSolanaRpc(url);
    clients.set(url, rpc);
  }
  if (!checkedUrls.has(url)) {
    const hash = String(await rpc.getGenesisHash().send());
    if (hash !== MAINNET_GENESIS_HASH) throw new MainnetUnavailable('MAINNET_RPC_URL does not point at mainnet');
    checkedUrls.add(url);
  }
  return rpc;
}

type SeekerRow = {
  sgt_mint: string | null;
  sgt_member: number | null;
  sgt_status: string | null;
  sgt_verified_at: number | null;
  sgt_checked_at: number | null;
  skr_name: string | null;
  skr_checked_at: number | null;
};

const SEEKER_COLUMNS = 'sgt_mint, sgt_member, sgt_status, sgt_verified_at, sgt_checked_at, skr_name, skr_checked_at';

function statusOf(r: SeekerRow | null): SeekerStatus {
  const stored = r?.sgt_status === 'none' || r?.sgt_status === 'moved' ? r.sgt_status : 'unchecked';
  return {
    status: r?.sgt_mint ? 'verified' : stored,
    mint: r?.sgt_mint ?? null,
    member: r?.sgt_mint ? (r.sgt_member ?? null) : null,
    verifiedAt: r?.sgt_mint ? (r.sgt_verified_at ?? null) : null,
    checkedAt: r?.sgt_checked_at ?? null,
    skrName: r?.skr_name ?? null,
  };
}

export async function seekerStatus(DB: D1Database, wallet: string): Promise<SeekerStatus> {
  const row = await DB.prepare(`SELECT ${SEEKER_COLUMNS} FROM players WHERE wallet = ?1`).bind(wallet).first<SeekerRow>();
  return statusOf(row);
}

/**
 * The wallet's primary .skr name from mainnet, at most once an hour unless `force`. Only the name
 * the wallet chose counts: anyone can send a name to a wallet, so other names it owns are ignored.
 * An RPC failure keeps the stored name and is retried on the next call.
 */
export async function refreshSkrName(env: Env, wallet: string, now: number, force = false): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT skr_name, skr_checked_at FROM players WHERE wallet = ?1`)
    .bind(wallet)
    .first<{ skr_name: string | null; skr_checked_at: number | null }>();
  if (!row) return null;
  if (!force && row.skr_checked_at !== null && now - row.skr_checked_at < NAME_CACHE_SEC) return row.skr_name;
  const name = await getPrimarySkrDomain(await mainnetRpc(env), address(wallet));
  await env.DB.prepare(`UPDATE players SET skr_name = ?2, skr_checked_at = ?3 WHERE wallet = ?1`).bind(wallet, name, now).run();
  return name;
}

/**
 * Reads the wallet's Genesis Tokens on mainnet and claims one for it: the one it already claimed if
 * it still holds it, else the lowest-numbered one it holds, taking the claim from any wallet that
 * no longer holds that token. A wallet that holds none loses its claim. Throws MainnetUnavailable
 * or the RPC's own error when mainnet cannot be read.
 */
export async function verifySeeker(env: Env, wallet: string, now: number): Promise<SeekerStatus> {
  const DB = env.DB;
  const row = await DB.prepare(`SELECT ${SEEKER_COLUMNS} FROM players WHERE wallet = ?1`).bind(wallet).first<SeekerRow>();
  if (!row) throw new Error('no player for this session');
  if (row.sgt_checked_at !== null && now - row.sgt_checked_at < CHECK_GAP_SEC) return statusOf(row);

  const rpc = await mainnetRpc(env);
  const tokens = await getSeekerGenesisTokens(rpc, address(wallet));
  const keep = tokens.find((t) => String(t.mint) === row.sgt_mint) ?? tokens[0];

  if (!keep) {
    await DB.prepare(
      `UPDATE players SET sgt_mint = NULL, sgt_member = NULL, sgt_verified_at = NULL, sgt_status = 'none', sgt_checked_at = ?2
       WHERE wallet = ?1`,
    )
      .bind(wallet, now)
      .run();
  } else if (String(keep.mint) === row.sgt_mint) {
    await DB.prepare(`UPDATE players SET sgt_member = ?2, sgt_status = 'verified', sgt_checked_at = ?3 WHERE wallet = ?1`)
      .bind(wallet, Number(keep.memberNumber), now)
      .run();
  } else {
    // An NFT sits in one wallet, so any other wallet still claiming this token no longer holds it.
    await DB.batch([
      DB.prepare(
        `UPDATE players SET sgt_mint = NULL, sgt_member = NULL, sgt_verified_at = NULL, sgt_status = 'moved'
         WHERE sgt_mint = ?1 AND wallet <> ?2`,
      ).bind(String(keep.mint), wallet),
      DB.prepare(
        `UPDATE players SET sgt_mint = ?2, sgt_member = ?3, sgt_verified_at = ?4, sgt_status = 'verified', sgt_checked_at = ?4
         WHERE wallet = ?1`,
      ).bind(wallet, String(keep.mint), Number(keep.memberNumber), now),
    ]);
  }
  await refreshSkrName(env, wallet, now, true).catch(() => undefined);
  return seekerStatus(DB, wallet);
}

/** Read-only, for operators: what mainnet says about any wallet. Claims nothing. */
export async function inspectWallet(env: Env, wallet: string) {
  const rpc = await mainnetRpc(env);
  const tokens = await getSeekerGenesisTokens(rpc, address(wallet));
  return {
    wallet,
    genesisTokens: tokens.map((t) => ({ mint: String(t.mint), member: Number(t.memberNumber) })),
    skrName: await getPrimarySkrDomain(rpc, address(wallet)),
  };
}
