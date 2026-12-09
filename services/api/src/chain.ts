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
const PROGRAM = address(LEDGER_PROGRAM_ID);
const SYSTEM = address(SYSTEM_PROGRAM_ID);
/** After sending, give the transaction this long to land before reading the account again. */
const CONFIRM_WAIT_SEC = 45;
/** After an RPC or program error, wait this long before trying again. */
const ERROR_WAIT_SEC = 600;

type SolanaRpc = ReturnType<typeof createSolanaRpc>;
export const rpcFor = (env: Env): SolanaRpc => createSolanaRpc(env.SOLANA_RPC_URL || DEFAULT_RPC);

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

async function sendOne(rpc: SolanaRpc, payer: KeyPairSigner, ix: Instruction): Promise<string> {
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

type ChainClassRow = ClassRow & { chain_opened: number; chain_settled: number };

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 300);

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
    .first<ChainClassRow>();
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
    const error = errText(e);
    await DB.prepare(`UPDATE classes SET chain_attempt_at = ?2, chain_error = ?3 WHERE id = ?1`)
      .bind(cls.id, now + ERROR_WAIT_SEC, error)
      .run();
    return { job: 'chain', id: cls.id, error };
  }
}

export type SealCheck = { status: 'sealed'; sealedAt: number } | { status: 'pending' } | { status: 'mismatch'; reason: string };

/** Reads the player's Seal account and compares it with the stored lock. */
export async function checkSeal(env: Env, classId: number, wallet: string, lockHashHex: string): Promise<SealCheck> {
  const data = await readLedgerAccount(rpcFor(env), await sealAddress(classId, wallet));
  if (!data) return { status: 'pending' };
  const seal = decodeSealAccount(data);
  if (!seal) return { status: 'mismatch', reason: 'not a seal account' };
  if (seal.classId !== classId) return { status: 'mismatch', reason: 'the seal is for another class' };
  if (base58Encode(seal.player) !== wallet) return { status: 'mismatch', reason: 'the seal belongs to another wallet' };
  if (toHex(seal.lockHash) !== lockHashHex) return { status: 'mismatch', reason: 'the sealed hash differs from your lock' };
  return { status: 'sealed', sealedAt: seal.sealedAt };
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
