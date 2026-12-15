// Nonces, Sign In With Solana, sessions and signed locks. Signatures are Ed25519 over the exact
// message bytes, checked with Web Crypto against the wallet's 32-byte public key.

import type { ClassRow } from './classes';
import {
  SIGN_IN_DOMAIN,
  isOurSignInDomain,
  base58Decode,
  base58Encode,
  fromBase64,
  fromBase64Url,
  isAddress,
  isoSec,
  multiplierAt,
  parseLockMessage,
  parseSignInMessage,
  type SignInFields,
  sha256,
  slateTag,
  toHex,
  utf8,
  type MyLock,
  type NonceResponse,
  type SessionResponse,
} from './shared';
import { myLock } from './views';

export const NONCE_TTL_SEC = 300;
export const SESSION_TTL_SEC = 30 * 86400;
/** Clock difference allowed between the phone and the Worker. */
const SKEW_SEC = 600;
/** Nonces one IP address may request per minute. */
export const NONCES_PER_IP_PER_MINUTE = 30;

export type Purpose = 'signin' | 'lock' | 'claim';
export type Failure = { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Failure => ({ ok: false, status, code, error });

export function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function randomToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function issueNonce(
  DB: D1Database,
  purpose: Purpose,
  wallet: string | null,
  now: number,
  ip: string | null,
): Promise<NonceResponse | Failure> {
  if (ip) {
    const recent = await DB.prepare(`SELECT COUNT(*) AS n FROM nonces WHERE ip = ?1 AND created_at >= ?2`)
      .bind(ip, now - 60)
      .first<{ n: number }>();
    if ((recent?.n ?? 0) >= NONCES_PER_IP_PER_MINUTE) return fail(429, 'rate_limited', 'Too many requests. Try again in a minute.');
  }
  const nonce = randomHex(8);
  await DB.batch([
    DB.prepare(
      `INSERT INTO nonces (nonce, wallet, purpose, created_at, expires_at, ip) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    ).bind(nonce, wallet, purpose, now, now + NONCE_TTL_SEC, ip),
    DB.prepare(`DELETE FROM nonces WHERE expires_at < ?1`).bind(now - 86400),
  ]);
  return { nonce, issuedAt: isoSec(now), expiresAt: now + NONCE_TTL_SEC };
}

/** Marks a nonce used. True only for an unused, unexpired nonce of this purpose (and wallet, when bound). */
export async function burnNonce(DB: D1Database, nonce: string, purpose: Purpose, wallet: string | null, now: number): Promise<boolean> {
  const row = await DB.prepare(
    `UPDATE nonces SET used_at = ?4
     WHERE nonce = ?1 AND purpose = ?2 AND used_at IS NULL AND expires_at >= ?4
       AND ((?3 IS NULL AND wallet IS NULL) OR wallet = ?3)
     RETURNING nonce`,
  )
    .bind(nonce, purpose, wallet, now)
    .first<{ nonce: string }>();
  return row !== null;
}

/** A 64-byte signature sent as base58 or base64. */
export function decodeSignature(s: unknown): Uint8Array | null {
  if (typeof s !== 'string' || s.length === 0 || s.length > 200) return null;
  const b58 = base58Decode(s);
  if (b58?.length === 64) return b58;
  const b64 = fromBase64(s);
  return b64?.length === 64 ? b64 : null;
}

export async function verifyEd25519(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('raw', publicKey as Uint8Array<ArrayBuffer>, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, signature as Uint8Array<ArrayBuffer>, message as Uint8Array<ArrayBuffer>);
  } catch {
    return false;
  }
}

const parseTime = (s: string | undefined): number | null => {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
};

export async function createSession(DB: D1Database, wallet: string, now: number): Promise<SessionResponse> {
  const token = randomToken();
  const expiresAt = now + SESSION_TTL_SEC;
  await DB.batch([
    DB.prepare(`INSERT INTO sessions (token_hash, wallet, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)`).bind(
      toHex(await sha256(token)),
      wallet,
      now,
      expiresAt,
    ),
    DB.prepare(
      `INSERT INTO players (wallet, created_at, last_seen_at) VALUES (?1, ?2, ?2)
       ON CONFLICT(wallet) DO UPDATE SET last_seen_at = excluded.last_seen_at, deleted_at = NULL`,
    ).bind(wallet, now),
    DB.prepare(`DELETE FROM sessions WHERE expires_at < ?1`).bind(now),
  ]);
  return { token, wallet, expiresAt };
}

export type SignInBody = { address?: unknown; signedMessage?: unknown; signature?: unknown };

/**
 * The signed Sign In With Solana message inside signedMessage. Usually the bytes are the message
 * itself. A wallet that signs without returning the message (Phantom) leaves the wallet adapter to
 * hand back the text it built, base64url-encoded, which the app then encodes once more; that layer
 * is unwrapped here. The signature is always checked over the inner message bytes.
 */
export function readSignInMessage(bytes: Uint8Array): { bytes: Uint8Array; fields: SignInFields } | null {
  const text = new TextDecoder().decode(bytes);
  const fields = parseSignInMessage(text);
  if (fields) return { bytes, fields };
  const inner = fromBase64Url(text.trim());
  const innerFields = inner ? parseSignInMessage(new TextDecoder().decode(inner)) : null;
  return inner && innerFields ? { bytes: inner, fields: innerFields } : null;
}

/**
 * Verifies the output of solana:signIn (or signMessages over the same text): the message is a
 * sign-in for our domain and this address, carries a fresh nonce we issued, is within its time
 * bounds, and the Ed25519 signature checks out. Then the nonce is burned and a session created.
 */
export async function signIn(
  DB: D1Database,
  body: SignInBody,
  now: number,
  domain = SIGN_IN_DOMAIN,
): Promise<{ ok: true; session: SessionResponse } | Failure> {
  const address = typeof body.address === 'string' ? body.address : '';
  if (!isAddress(address)) return fail(400, 'bad_address', 'address must be a Solana address');
  const outer = typeof body.signedMessage === 'string' ? fromBase64(body.signedMessage) : null;
  if (!outer || outer.length === 0 || outer.length > 4096) {
    return fail(400, 'bad_message', 'signedMessage must be the signed bytes in base64');
  }
  const signature = decodeSignature(body.signature);
  if (!signature) return fail(400, 'bad_signature', 'signature must be 64 bytes in base58 or base64');

  const read = readSignInMessage(outer);
  if (!read) return fail(400, 'bad_message', 'not a Sign In With Solana message');
  const { bytes: messageBytes, fields } = read;
  if (!isOurSignInDomain(fields.domain, domain)) return fail(401, 'wrong_domain', `sign-in domain must be ${domain}`);
  if (fields.address !== address) return fail(401, 'wrong_address', 'the message is for a different address');
  if (!fields.nonce) return fail(401, 'no_nonce', 'the message has no nonce');
  const issuedAt = parseTime(fields.issuedAt);
  if (issuedAt === null || Math.abs(now - issuedAt) > SKEW_SEC) return fail(401, 'stale', 'the sign-in request is too old or from the future');
  const expires = parseTime(fields.expirationTime);
  if (expires !== null && expires < now - 30) return fail(401, 'expired', 'the sign-in request has expired');
  const notBefore = parseTime(fields.notBefore);
  if (notBefore !== null && notBefore > now + SKEW_SEC) return fail(401, 'not_yet', 'the sign-in request is not valid yet');

  const publicKey = base58Decode(address) as Uint8Array;
  if (!(await verifyEd25519(publicKey, messageBytes, signature))) return fail(401, 'bad_signature', 'the signature does not match');
  if (!(await burnNonce(DB, fields.nonce, 'signin', null, now))) return fail(401, 'bad_nonce', 'the nonce is unknown, used or expired');
  return { ok: true, session: await createSession(DB, address, now) };
}

/** The wallet behind `Authorization: Bearer <token>`, if the session is live. */
export async function sessionWallet(DB: D1Database, request: Request, now: number): Promise<string | null> {
  const header = request.headers.get('authorization') ?? '';
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header);
  if (!m) return null;
  const row = await DB.prepare(`SELECT wallet FROM sessions WHERE token_hash = ?1 AND expires_at > ?2`)
    .bind(toHex(await sha256(m[1] as string)), now)
    .first<{ wallet: string }>();
  return row?.wallet ?? null;
}

export type LockBody = { message?: unknown; signature?: unknown };

/**
 * Verifies a signed lock: the class is taking calls, the message is canonical and names this class,
 * its slate, this wallet and a fresh lock nonce, and the wallet signed it. One lock per wallet per class.
 */
export async function lockCalls(
  DB: D1Database,
  cls: ClassRow,
  wallet: string,
  body: LockBody,
  now: number,
): Promise<{ ok: true; lock: MyLock } | Failure> {
  if (cls.status !== 'open' || now < cls.opens_at || now >= cls.locks_at) {
    return fail(409, 'class_closed', 'this class is not taking calls');
  }
  const message = typeof body.message === 'string' ? body.message : '';
  const f = parseLockMessage(message);
  if (!f) return fail(400, 'bad_message', 'not a lock message in the expected format');
  if (f.classId !== cls.id) return fail(400, 'wrong_class', 'the message is for a different class');
  if (!cls.slate_hash || f.slate !== slateTag(cls.slate_hash)) return fail(400, 'wrong_slate', 'the message has a different slate');
  if (f.wallet !== wallet) return fail(401, 'wrong_wallet', 'the message is for a different wallet');
  const issuedAt = parseTime(f.issuedAt);
  if (issuedAt === null || Math.abs(now - issuedAt) > SKEW_SEC) return fail(401, 'stale', 'the lock message is too old or from the future');
  const signature = decodeSignature(body.signature);
  if (!signature) return fail(400, 'bad_signature', 'signature must be 64 bytes in base58 or base64');

  const existing = await DB.prepare(`SELECT 1 AS x FROM locks WHERE class_id = ?1 AND wallet = ?2`).bind(cls.id, wallet).first();
  if (existing) return fail(409, 'already_locked', 'you already locked this class');
  const bytes = utf8(message);
  if (!(await verifyEd25519(base58Decode(wallet) as Uint8Array, bytes, signature))) {
    return fail(401, 'bad_signature', 'the signature does not match');
  }
  if (!(await burnNonce(DB, f.nonce, 'lock', wallet, now))) return fail(401, 'bad_nonce', 'the nonce is unknown, used or expired');

  const multiplier = multiplierAt(now, cls.opens_at);
  const lockHash = toHex(await sha256(bytes));
  const calls = f.calls.join('');
  const inserted = await DB.prepare(
    `INSERT OR IGNORE INTO locks (class_id, wallet, calls, message, signature, lock_hash, locked_at, multiplier)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
  )
    .bind(cls.id, wallet, calls, message, base58Encode(signature), lockHash, now, multiplier)
    .run();
  if (!inserted.meta.changes) return fail(409, 'already_locked', 'you already locked this class');
  return { ok: true, lock: myLock({ calls, locked_at: now, multiplier, lock_hash: lockHash, seal_sig: null, sealed_at: null }) };
}
