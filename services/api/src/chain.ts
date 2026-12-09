// The ledger program on devnet: the oracle writes open_class at T0 and settle_class after
// settlement, the Worker reads seal accounts to confirm a player's seal, and a small drip gives
// testers enough devnet SOL for a seal. Everything is idempotent: the job reads the class account
// first and only sends what is missing, so a dropped transaction is simply sent again.

import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  estimateAndSetResourceLimitsFactory,
  estimateResourceLimitsFactory,
  fillTransactionMessageProvisoryResourceLimits,
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getProgramDerivedAddress,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
} from '@solana/kit';
import { getCards, type ClassRow, type JobSummary } from './classes';
import type { Env } from './env';
import {
  LEDGER_CLUSTER,
  LEDGER_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  base58Encode,
  classSeeds,
  concat,
  configSeeds,
  decodeClassAccount,
  decodeSealAccount,
  fromBase64,
  fromHex,
  openClassData,
  outcomeMasks,
  sealSeeds,
  settleClassData,
  toHex,
  u32le,
  type Outcome,
} from './shared';

export const DEFAULT_RPC = 'https://api.devnet.solana.com';
/** Devnet's genesis hash. Nothing is sent through an RPC that reports any other cluster. */
export const DEVNET_GENESIS_HASH = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const PROGRAM = address(LEDGER_PROGRAM_ID);
const SYSTEM = address(SYSTEM_PROGRAM_ID);
/** After sending, give the transaction this long to land before reading the account again. */
const CONFIRM_WAIT_SEC = 45;
/** After an RPC or program error, wait this long before trying again. */
const ERROR_WAIT_SEC = 600;

type SolanaRpc = ReturnType<typeof createSolanaRpc>;

/** An error's message, kept short, with the RPC URL (which can carry a key) taken out. */
function errText(e: unknown, env?: Env): string {
  let text = e instanceof Error ? e.message : String(e);
  if (env?.SOLANA_RPC_URL) text = text.split(env.SOLANA_RPC_URL).join('[rpc url]');
  return text.replace(/(api[-_]?key=)[^&\s'"]+/gi, '$1[hidden]').slice(0, 300);
}

const rpcs = new Map<string, SolanaRpc>();
/** One client per URL for the isolate's life, so the cluster check runs once per URL. */
export function rpcFor(env: Env): SolanaRpc {
  const url = env.SOLANA_RPC_URL || DEFAULT_RPC;
  let rpc = rpcs.get(url);
  if (!rpc) {
    rpc = createSolanaRpc(url);
    rpcs.set(url, rpc);
  }
  return rpc;
}

export type RpcCheck = {
  configured: boolean;
  host: string;
  ok: boolean;
  devnet?: boolean;
  slot?: string;
  ms: number;
  error?: string;
};

/** Which RPC the Worker uses (its host only, never the key) and whether it answers as devnet. */
export async function rpcCheck(env: Env): Promise<RpcCheck> {
  const url = env.SOLANA_RPC_URL || DEFAULT_RPC;
  const configured = Boolean(env.SOLANA_RPC_URL);
  let host = 'not a valid URL';
  try {
    host = new URL(url).host;
  } catch {
    return { configured, host, ok: false, ms: 0, error: 'SOLANA_RPC_URL is not a valid URL' };
  }
  const started = Date.now();
  try {
    const rpc = rpcFor(env);
    const devnet = (await genesisOf(rpc)) === DEVNET_GENESIS_HASH;
    const slot = await rpc.getSlot({ commitment: 'confirmed' }).send();
    return { configured, host, ok: true, devnet, slot: slot.toString(), ms: Date.now() - started };
  } catch (e) {
    return { configured, host, ok: false, ms: Date.now() - started, error: errText(e, env) };
  }
}

let oracleCache: { raw: string; signer: KeyPairSigner } | null = null;

/** The oracle keypair from the ORACLE_KEYPAIR secret (a JSON array of 64 bytes), or null when unset. */
export async function oracleSigner(env: Env): Promise<KeyPairSigner | null> {
  const raw = env.ORACLE_KEYPAIR;
  if (!raw) return null;
  if (oracleCache?.raw === raw) return oracleCache.signer;
  const signer = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(raw) as number[]));
  oracleCache = { raw, signer };
  return signer;
}

const pda = async (seeds: Uint8Array[]): Promise<Address> =>
  (await getProgramDerivedAddress({ programAddress: PROGRAM, seeds }))[0];
export const configAddress = (): Promise<Address> => pda(configSeeds());
export const classAddress = (id: number): Promise<Address> => pda(classSeeds(id));
export const sealAddress = (id: number, player: string): Promise<Address> =>
  pda(sealSeeds(id, new Uint8Array(getAddressEncoder().encode(address(player)))));

/** Account data, only when the account exists and is owned by the ledger program. */
export async function readLedgerAccount(rpc: SolanaRpc, at: Address): Promise<Uint8Array | null> {
  const { value } = await rpc.getAccountInfo(at, { encoding: 'base64', commitment: 'confirmed' }).send();
  if (!value || value.owner !== PROGRAM) return null;
  return fromBase64(value.data[0]);
}

const DATA_PAGE = 32 * 1024;
type Estimator = ReturnType<typeof estimateResourceLimitsFactory>;

/** v1 limits left unset are zero, so measure both by simulation, then add 20% compute and round data up to a 32 KiB page. */
function withHeadroom(estimate: Estimator): Estimator {
  return (async (message: Parameters<Estimator>[0], config?: Parameters<Estimator>[1]) => {
    const r = await estimate(message, config);
    return {
      ...r,
      computeUnitLimit: Math.ceil(r.computeUnitLimit * 1.2) + 1_000,
      loadedAccountsDataSizeLimit: Math.ceil(((r.loadedAccountsDataSizeLimit ?? 0) + 1_024) / DATA_PAGE) * DATA_PAGE,
    };
  }) as Estimator;
}

const checkedClusters = new Map<SolanaRpc, string>();

async function genesisOf(rpc: SolanaRpc): Promise<string> {
  const known = checkedClusters.get(rpc);
  if (known) return known;
  const hash = String(await rpc.getGenesisHash().send());
  checkedClusters.set(rpc, hash);
  return hash;
}

async function sendOne(rpc: SolanaRpc, payer: KeyPairSigner, ix: Instruction): Promise<string> {
  if ((await genesisOf(rpc)) !== DEVNET_GENESIS_HASH) throw new Error('SOLANA_RPC_URL does not point at devnet, so nothing was sent');
  const { value: latest } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const draft = fillTransactionMessageProvisoryResourceLimits(
    pipe(
      createTransactionMessage({ version: 1 }),
      (m) => setTransactionMessageFeePayerSigner(payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m),
      (m) => appendTransactionMessageInstruction(ix, m),
    ),
  );
  const message = await estimateAndSetResourceLimitsFactory(withHeadroom(estimateResourceLimitsFactory({ rpc })))(draft);
  const signed = await signTransactionMessageWithSigners(message);
  await rpc
    .sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' })
    .send();
  return getSignatureFromTransaction(signed);
}

export async function openClassInstruction(oracle: Address, cls: ClassRow): Promise<Instruction> {
  const hash = cls.slate_hash ? fromHex(cls.slate_hash) : null;
  if (!hash || hash.length !== 32) throw new Error(`class ${cls.id} has no slate hash`);
  return {
    programAddress: PROGRAM,
    accounts: [
      { address: oracle, role: AccountRole.WRITABLE_SIGNER },
      { address: await configAddress(), role: AccountRole.READONLY },
      { address: await classAddress(cls.id), role: AccountRole.WRITABLE },
      { address: SYSTEM, role: AccountRole.READONLY },
    ],
    data: openClassData(cls.id, hash, cls.opens_at, cls.locks_at),
  };
}

export async function settleClassInstruction(oracle: Address, id: number, outcomes: Outcome[]): Promise<Instruction> {
  const masks = outcomeMasks(outcomes);
  return {
    programAddress: PROGRAM,
    accounts: [
      { address: oracle, role: AccountRole.READONLY_SIGNER },
      { address: await configAddress(), role: AccountRole.READONLY },
      { address: await classAddress(id), role: AccountRole.WRITABLE },
    ],
    data: settleClassData(id, masks.survived, masks.void),
  };
}

/**
 * Brings one class's on-chain state in line with D1: open_class once its slate is fixed and it has
 * opened, settle_class once it has settled. Returns null when nothing is due or no oracle is set.
 */
export async function chainJob(env: Env, now: number): Promise<JobSummary | null> {
  const oracle = await oracleSigner(env);
  if (!oracle) return null;
  const DB = env.DB;
  const cls = await DB.prepare(
    `SELECT * FROM classes
     WHERE slate_hash IS NOT NULL
       AND ((status IN ('open', 'settled') AND chain_opened = 0) OR (status = 'settled' AND chain_settled = 0))
       AND (chain_attempt_at IS NULL OR chain_attempt_at <= ?1)
     ORDER BY id LIMIT 1`,
  )
    .bind(now)
    .first<ClassRow>();
  if (!cls) return null;
  const rpc = rpcFor(env);
  try {
    const data = await readLedgerAccount(rpc, await classAddress(cls.id));
    const onChain = data ? decodeClassAccount(data) : null;
    if (!onChain) {
      const sig = await sendOne(rpc, oracle, await openClassInstruction(oracle.address, cls));
      await DB.prepare(`UPDATE classes SET open_sig = ?2, chain_attempt_at = ?3, chain_error = NULL WHERE id = ?1`)
        .bind(cls.id, sig, now + CONFIRM_WAIT_SEC)
        .run();
      return { job: 'chain', id: cls.id, sent: 'open_class', sig };
    }
    if (!cls.chain_opened) {
      if (toHex(onChain.slateHash) !== cls.slate_hash) {
        await DB.prepare(`UPDATE classes SET chain_opened = -1, chain_error = ?2 WHERE id = ?1`)
          .bind(cls.id, 'the slate hash on chain differs from D1')
          .run();
        return { job: 'chain', id: cls.id, error: 'slate hash mismatch' };
      }
      await DB.prepare(`UPDATE classes SET chain_opened = 1, chain_error = NULL WHERE id = ?1`).bind(cls.id).run();
      return { job: 'chain', id: cls.id, confirmed: 'open_class' };
    }
    if (cls.status === 'settled' && !cls.chain_settled) {
      const outcomes = (await getCards(DB, cls.id)).map((c) => (c.outcome ?? 'V') as Outcome);
      const masks = outcomeMasks(outcomes);
      if (onChain.settled) {
        const same = onChain.survivedMask === masks.survived && onChain.voidMask === masks.void;
        await DB.prepare(`UPDATE classes SET chain_settled = ?2, chain_error = ?3 WHERE id = ?1`)
          .bind(cls.id, same ? 1 : -1, same ? null : 'outcomes on chain differ from D1 (settled on chain before a resettle)')
          .run();
        return { job: 'chain', id: cls.id, confirmed: 'settle_class', same };
      }
      const sig = await sendOne(rpc, oracle, await settleClassInstruction(oracle.address, cls.id, outcomes));
      await DB.prepare(`UPDATE classes SET settle_sig = ?2, chain_attempt_at = ?3, chain_error = NULL WHERE id = ?1`)
        .bind(cls.id, sig, now + CONFIRM_WAIT_SEC)
        .run();
      return { job: 'chain', id: cls.id, sent: 'settle_class', sig };
    }
    return null;
  } catch (e) {
    const error = errText(e, env);
    await DB.prepare(`UPDATE classes SET chain_attempt_at = ?2, chain_error = ?3 WHERE id = ?1`)
      .bind(cls.id, now + ERROR_WAIT_SEC, error)
      .run();
    return { job: 'chain', id: cls.id, error };
  }
}

export type SealCheck = { status: 'sealed'; sealedAt: number } | { status: 'pending' } | { status: 'mismatch'; reason: string };

/** Compares a Seal account's data (owned by the ledger program) with a stored lock. */
export function matchSeal(data: Uint8Array, classId: number, wallet: string, lockHashHex: string): SealCheck {
  const seal = decodeSealAccount(data);
  if (!seal) return { status: 'mismatch', reason: 'not a seal account' };
  if (seal.classId !== classId) return { status: 'mismatch', reason: 'the seal is for another class' };
  if (base58Encode(seal.player) !== wallet) return { status: 'mismatch', reason: 'the seal belongs to another wallet' };
  if (toHex(seal.lockHash) !== lockHashHex) return { status: 'mismatch', reason: 'the sealed hash differs from your lock' };
  return { status: 'sealed', sealedAt: seal.sealedAt };
}

/** Reads the player's Seal account and compares it with the stored lock. */
export async function checkSeal(env: Env, classId: number, wallet: string, lockHashHex: string): Promise<SealCheck> {
  const data = await readLedgerAccount(rpcFor(env), await sealAddress(classId, wallet));
  return data ? matchSeal(data, classId, wallet, lockHashHex) : { status: 'pending' };
}

/** No seal can land after the lock; this margin covers confirmation lag before the sweep reads. */
const SEAL_SWEEP_AFTER_LOCK_SEC = 120;
/** Each sealed lock costs one more RPC call, so a sweep stays well inside 50 external requests a run. */
const SEAL_SWEEP_BATCH = 20;
/** getSignaturesForAddress's maximum page. A seal account with more history than this is not trusted for a link. */
const SIGNATURE_PAGE = 1000;

/** The transaction that created a seal account: the oldest successful one in its history. */
async function sealTransaction(
  rpc: SolanaRpc,
  at: Address,
  commitment: 'confirmed' | 'finalized',
): Promise<string | null> {
  const sigs = await rpc.getSignaturesForAddress(at, { limit: SIGNATURE_PAGE, commitment }).send();
  if (sigs.length >= SIGNATURE_PAGE) return null;
  for (let i = sigs.length - 1; i >= 0; i -= 1) {
    const s = sigs[i];
    if (s && s.err === null) return s.signature;
  }
  return null;
}

/** The seal transaction for a player's lock, read from the chain rather than taken from the app. */
export async function findSealTransaction(env: Env, classId: number, wallet: string): Promise<string | null> {
  return sealTransaction(rpcFor(env), await sealAddress(classId, wallet), 'confirmed');
}

/**
 * Seals the app never confirmed (it closed, or the RPC failed while it polled). After a class
 * locks, each such lock's seal account is read once; a seal that matches the lock is recorded
 * with the transaction that made it. Returns null when there is nothing to check.
 */
export async function sealSweep(env: Env, now: number): Promise<JobSummary | null> {
  const DB = env.DB;
  const { results: locks } = await DB.prepare(
    `SELECT l.class_id, l.wallet, l.lock_hash FROM locks l JOIN classes c ON c.id = l.class_id
     WHERE l.seal_checked = 0 AND l.sealed_at IS NULL AND c.locks_at + ?2 <= ?1
     ORDER BY l.class_id, l.wallet LIMIT ?3`,
  )
    .bind(now, SEAL_SWEEP_AFTER_LOCK_SEC, SEAL_SWEEP_BATCH)
    .all<{ class_id: number; wallet: string; lock_hash: string }>();
  if (locks.length === 0) return null;
  const rpc = rpcFor(env);
  const addresses = await Promise.all(locks.map((l) => sealAddress(l.class_id, l.wallet)));
  const { value: accounts } = await rpc
    .getMultipleAccounts(addresses, { encoding: 'base64', commitment: 'finalized' })
    .send();
  const updates: D1PreparedStatement[] = [];
  let sealed = 0;
  let mismatched = 0;
  for (const [i, l] of locks.entries()) {
    const account = accounts[i];
    const at = addresses[i] as Address;
    const data = account && account.owner === PROGRAM ? fromBase64(account.data[0]) : null;
    const check: SealCheck = data ? matchSeal(data, l.class_id, l.wallet, l.lock_hash) : { status: 'pending' };
    if (check.status === 'sealed') {
      sealed += 1;
      updates.push(
        DB.prepare(
          `UPDATE locks SET sealed_at = ?3, seal_sig = COALESCE(seal_sig, ?4), seal_cluster = 'devnet', seal_checked = 1
           WHERE class_id = ?1 AND wallet = ?2`,
        ).bind(l.class_id, l.wallet, check.sealedAt, await sealTransaction(rpc, at, 'finalized')),
      );
    } else {
      if (check.status === 'mismatch') mismatched += 1;
      updates.push(DB.prepare(`UPDATE locks SET seal_checked = 1 WHERE class_id = ?1 AND wallet = ?2`).bind(l.class_id, l.wallet));
    }
  }
  await DB.batch(updates);
  return { job: 'seals', checked: locks.length, sealed, mismatched };
}

// Devnet SOL for testers' seals: 0.01 SOL, once per wallet per UTC day.

export const DRIP_LAMPORTS = 10_000_000n;
const DRIP_SKIP_ABOVE = 5_000_000n;
const DRIPS_PER_IP_PER_DAY = 5;

function transferInstruction(from: Address, to: Address, lamports: bigint): Instruction {
  const amount = new Uint8Array(8);
  new DataView(amount.buffer).setBigUint64(0, lamports, true);
  return {
    programAddress: SYSTEM,
    accounts: [
      { address: from, role: AccountRole.WRITABLE_SIGNER },
      { address: to, role: AccountRole.WRITABLE },
    ],
    data: concat(u32le(2), amount),
  };
}

export type DripResult =
  | { ok: true; sig: string | null; lamports: string; note?: string }
  | { ok: false; status: number; code: string; error: string };

export async function drip(env: Env, wallet: string, now: number, ip: string | null): Promise<DripResult> {
  const oracle = await oracleSigner(env);
  if (!oracle) return { ok: false, status: 503, code: 'drip_off', error: 'the devnet drip is not set up' };
  const DB = env.DB;
  const day = Math.floor(now / 86400);
  if (await DB.prepare(`SELECT 1 AS x FROM drips WHERE wallet = ?1 AND day = ?2`).bind(wallet, day).first()) {
    return { ok: false, status: 429, code: 'already_dripped', error: 'one drip per wallet per day' };
  }
  if (ip) {
    const n = await DB.prepare(`SELECT COUNT(*) AS n FROM drips WHERE ip = ?1 AND at >= ?2`).bind(ip, now - 86400).first<{ n: number }>();
    if ((n?.n ?? 0) >= DRIPS_PER_IP_PER_DAY) return { ok: false, status: 429, code: 'rate_limited', error: 'too many drips from this network today' };
  }
  const rpc = rpcFor(env);
  const { value: balance } = await rpc.getBalance(address(wallet), { commitment: 'confirmed' }).send();
  if (balance >= DRIP_SKIP_ABOVE) {
    return { ok: true, sig: null, lamports: '0', note: `this wallet already has enough ${LEDGER_CLUSTER} SOL for a seal` };
  }
  const sig = await sendOne(rpc, oracle, transferInstruction(oracle.address, address(wallet), DRIP_LAMPORTS));
  await DB.prepare(`INSERT INTO drips (wallet, day, lamports, sig, at, ip) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`)
    .bind(wallet, day, Number(DRIP_LAMPORTS), sig, now, ip)
    .run();
  return { ok: true, sig, lamports: DRIP_LAMPORTS.toString() };
}
