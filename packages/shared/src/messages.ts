// Plain-text messages that players sign: the lock message and Sign In With Solana.
// The app builds them, the wallet signs them, and the Worker parses, rebuilds and verifies them.

import { isAddress, sha256, toHex, utf8 } from './bytes';
import type { Call } from './rules';

// Lock message

export const LOCK_TITLE = 'Graduates: lock my calls';

export type LockFields = {
  classId: number;
  calls: Call[];
  /** First 16 hex characters of the class's slate hash. */
  slate: string;
  wallet: string;
  nonce: string;
  /** ISO 8601 UTC to the second, e.g. 2026-12-11T13:04:12Z. */
  issuedAt: string;
};

/**
 * Graduates: lock my calls
 * Class: 14
 * Calls: 1 Survive, 2 Rug, 3 Survive, 4 Survive, 5 Rug
 * Slate: 9f2c41d07ab3e5c8
 * Wallet: 9oWz3kq7HcY5mPq2vTt8fRrXb1dLsZ6aGn4uJhEw2Vcy
 * Nonce: 4c1f0b9e2a7d5e31
 * Issued at: 2026-12-11T13:04:12Z
 */
export function buildLockMessage(f: LockFields): string {
  return [
    LOCK_TITLE,
    `Class: ${f.classId}`,
    `Calls: ${f.calls.map((c, i) => `${i + 1} ${c === 'S' ? 'Survive' : 'Rug'}`).join(', ')}`,
    `Slate: ${f.slate}`,
    `Wallet: ${f.wallet}`,
    `Nonce: ${f.nonce}`,
    `Issued at: ${f.issuedAt}`,
  ].join('\n');
}

const NONCE = /^[0-9a-f]{16}$/;
const ISO_SEC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** Parses a lock message and accepts it only in its exact canonical form. */
export function parseLockMessage(text: string): LockFields | null {
  const lines = text.split('\n');
  if (lines.length !== 7 || lines[0] !== LOCK_TITLE) return null;
  const field = (i: number, key: string): string | null => {
    const line = lines[i] ?? '';
    return line.startsWith(`${key}: `) ? line.slice(key.length + 2) : null;
  };
  const classText = field(1, 'Class');
  const callsText = field(2, 'Calls');
  const slate = field(3, 'Slate');
  const wallet = field(4, 'Wallet');
  const nonce = field(5, 'Nonce');
  const issuedAt = field(6, 'Issued at');
  if (!classText || !/^[1-9]\d{0,9}$/.test(classText)) return null;
  if (!callsText || !slate || !/^[0-9a-f]{16}$/.test(slate)) return null;
  if (!wallet || !isAddress(wallet) || !nonce || !NONCE.test(nonce)) return null;
  if (!issuedAt || !ISO_SEC.test(issuedAt) || !Number.isFinite(Date.parse(issuedAt))) return null;
  const parts = callsText.split(', ');
  if (parts.length !== 5) return null;
  const calls: Call[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i] === `${i + 1} Survive`) calls.push('S');
    else if (parts[i] === `${i + 1} Rug`) calls.push('R');
    else return null;
  }
  const fields: LockFields = { classId: Number(classText), calls, slate, wallet, nonce, issuedAt };
  return buildLockMessage(fields) === text ? fields : null;
}

/** The 32-byte hash a player writes on chain when sealing: SHA-256 of the signed lock message. */
export const lockHash = (message: string): Promise<Uint8Array> => sha256(message);

/**
 * The slate hash commits to a class before it opens: SHA-256 over the UTF-8 text
 * "{class}\n{mint 1}\n...\n{mint 5}\n{opens_at}", with the mints sorted ascending.
 */
export async function slateHash(classId: number, mints: readonly string[], classOpensAt: number): Promise<string> {
  const sorted = [...mints].sort();
  return toHex(await sha256(utf8([String(classId), ...sorted, String(classOpensAt)].join('\n'))));
}

export const slateTag = (slateHashHex: string): string => slateHashHex.slice(0, 16);

// Sign In With Solana (the text format of the Solana Wallet Standard's solana:signIn)

export type SignInFields = {
  domain: string;
  address: string;
  statement?: string;
  uri?: string;
  version?: string;
  chainId?: string;
  nonce?: string;
  issuedAt?: string;
  expirationTime?: string;
  notBefore?: string;
  requestId?: string;
  resources?: string[];
};

const HEADER_SUFFIX = ' wants you to sign in with your Solana account:';
const FIELD_KEYS: [keyof SignInFields, string][] = [
  ['uri', 'URI'],
  ['version', 'Version'],
  ['chainId', 'Chain ID'],
  ['nonce', 'Nonce'],
  ['issuedAt', 'Issued At'],
  ['expirationTime', 'Expiration Time'],
  ['notBefore', 'Not Before'],
  ['requestId', 'Request ID'],
];

/** The same text wallets build for solana:signIn; the app uses it when a wallet only offers signMessages. */
export function buildSignInMessage(f: SignInFields): string {
  let message = `${f.domain}${HEADER_SUFFIX}\n${f.address}`;
  if (f.statement) message += `\n\n${f.statement}`;
  const fields: string[] = [];
  for (const [key, label] of FIELD_KEYS) {
    const v = f[key];
    if (typeof v === 'string' && v.length > 0) fields.push(`${label}: ${v}`);
  }
  if (f.resources && f.resources.length > 0) {
    fields.push('Resources:');
    for (const r of f.resources) fields.push(`- ${r}`);
  }
  if (fields.length > 0) message += `\n\n${fields.join('\n')}`;
  return message;
}

const isFieldLine = (line: string): boolean =>
  line === 'Resources:' || FIELD_KEYS.some(([, label]) => line.startsWith(`${label}: `));

export function parseSignInMessage(text: string): SignInFields | null {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  const header = lines[0] ?? '';
  if (!header.endsWith(HEADER_SUFFIX)) return null;
  const domain = header.slice(0, -HEADER_SUFFIX.length);
  const address = lines[1] ?? '';
  if (domain.length === 0 || !isAddress(address)) return null;
  const out: SignInFields = { domain, address };
  let i = 2;
  if (i >= lines.length) return out;
  if (lines[i] !== '') return null;
  i += 1;
  if (i < lines.length && !isFieldLine(lines[i] as string)) {
    out.statement = lines[i] as string;
    i += 1;
    if (i >= lines.length) return out;
    if (lines[i] !== '') return null;
    i += 1;
  }
  for (; i < lines.length; i += 1) {
    const line = lines[i] as string;
    if (line === 'Resources:') {
      out.resources = [];
      for (i += 1; i < lines.length; i += 1) {
        const r = lines[i] as string;
        if (!r.startsWith('- ')) return null;
        out.resources.push(r.slice(2));
      }
      break;
    }
    const known = FIELD_KEYS.find(([, label]) => line.startsWith(`${label}: `));
    if (!known) return null;
    const [key, label] = known;
    if (out[key] !== undefined) return null;
    (out as Record<string, unknown>)[key] = line.slice(label.length + 2);
  }
  return out;
}

/**
 * The app's web address. Wallets show it as the app's identity, Phantom refuses identities that are
 * not https, and the site publishes the app's Digital Asset Links there.
 */
export const APP_ORIGIN = 'https://graduates.vigneshchaturvedi.workers.dev';
/** The domain the app puts in its sign-in requests: the host of APP_ORIGIN, as wallets expect. */
export const SIGN_IN_DOMAIN = 'graduates.vigneshchaturvedi.workers.dev';
/** Sign-in domains earlier builds used. The API still accepts them, so those builds keep working. */
export const LEGACY_SIGN_IN_DOMAINS: readonly string[] = ['graduates'];

/** True when a sign-in message's domain is ours: the current one, or one an earlier build used. */
export function isOurSignInDomain(domain: string | undefined, expected: string = SIGN_IN_DOMAIN): boolean {
  return domain !== undefined && (domain === expected || LEGACY_SIGN_IN_DOMAINS.includes(domain));
}
export const SIGN_IN_STATEMENT = 'Sign in to Graduates to lock your calls. This costs nothing and sends no transaction.';
