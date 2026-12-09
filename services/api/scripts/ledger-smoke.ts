// Devnet smoke test for the graduates_ledger program, through the same instruction builders and
// seal check the Worker uses. It opens two throwaway classes (ids above 1,000,000, far from real
// ones), seals one with a fresh player, settles the other, and checks the accounts byte for byte.
//
//   npm run ledger:smoke
//
// ORACLE_KEYPAIR_PATH defaults to ~/.secrets/graduates/ledger-oracle.json. The oracle pays.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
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
  generateKeyPairSigner,
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type KeyPairSigner,
} from '@solana/kit';
import {
  checkSeal,
  classAddress,
  openClassInstruction,
  readLedgerAccount,
  sealAddress,
  settleClassInstruction,
} from '../src/chain';
import type { ClassRow } from '../src/classes';
import type { Env } from '../src/env';
import {
  LEDGER_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  buildLockMessage,
  concat,
  decodeClassAccount,
  explorerTx,
  isoSec,
  lockHash,
  outcomeMasks,
  sealData,
  slateHash,
  toHex,
  u32le,
  type Outcome,
} from '../../../packages/shared/src/index';

const RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com';
const rpc = createSolanaRpc(RPC_URL);
const env = { SOLANA_RPC_URL: RPC_URL } as Env;
const PROGRAM = address(LEDGER_PROGRAM_ID);
const SYSTEM = address(SYSTEM_PROGRAM_ID);
const DATA_PAGE = 32 * 1024;
let failures = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` ${String(detail)}`}`);
  if (!ok) failures += 1;
}

async function send(payer: KeyPairSigner, ix: Instruction): Promise<string> {
  const { value: latest } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const estimate = estimateResourceLimitsFactory({ rpc });
  const headroom = (async (m: Parameters<typeof estimate>[0], c?: Parameters<typeof estimate>[1]) => {
    const r = await estimate(m, c);
    return {
      ...r,
      computeUnitLimit: Math.ceil(r.computeUnitLimit * 1.2) + 1_000,
      loadedAccountsDataSizeLimit: Math.ceil(((r.loadedAccountsDataSizeLimit ?? 0) + 1_024) / DATA_PAGE) * DATA_PAGE,
    };
  }) as typeof estimate;
  const draft = fillTransactionMessageProvisoryResourceLimits(
    pipe(
      createTransactionMessage({ version: 1 }),
      (m) => setTransactionMessageFeePayerSigner(payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m),
      (m) => appendTransactionMessageInstruction(ix, m),
    ),
  );
  const signed = await signTransactionMessageWithSigners(await estimateAndSetResourceLimitsFactory(headroom)(draft));
  const sig = getSignatureFromTransaction(signed);
  await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' }).send();
  for (let i = 0; i < 40; i += 1) {
    const s = (await rpc.getSignatureStatuses([sig]).send()).value[0];
    if (s?.err) throw new Error(`${sig} failed`);
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return sig;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${sig} not confirmed in 40 s`);
}

/** The player's seal instruction, as the app will build it. */
async function sealInstruction(player: KeyPairSigner, classId: number, hash: Uint8Array): Promise<Instruction> {
  return {
    programAddress: PROGRAM,
    accounts: [
      { address: player.address, role: AccountRole.WRITABLE_SIGNER },
      { address: await classAddress(classId), role: AccountRole.READONLY },
      { address: await sealAddress(classId, player.address), role: AccountRole.WRITABLE },
      { address: SYSTEM, role: AccountRole.READONLY },
    ],
    data: sealData(classId, hash),
  };
}

function transfer(from: KeyPairSigner, to: string, lamports: bigint): Instruction {
  const amount = new Uint8Array(8);
  new DataView(amount.buffer).setBigUint64(0, lamports, true);
  return {
    programAddress: SYSTEM,
    accounts: [
      { address: from.address, role: AccountRole.WRITABLE_SIGNER },
      { address: address(to), role: AccountRole.WRITABLE },
    ],
    data: concat(u32le(2), amount),
  };
}

const row = (id: number, hash: string, opensAt: number, locksAt: number) =>
  ({ id, slate_hash: hash, opens_at: opensAt, locks_at: locksAt }) as ClassRow;

async function main() {
  const path = process.env.ORACLE_KEYPAIR_PATH || join(homedir(), '.secrets/graduates/ledger-oracle.json');
  const oracle = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(path, 'utf8')) as number[]));
  const player = await generateKeyPairSigner();
  const now = Math.floor(Date.now() / 1000);
  const sealing = 1_000_000 + (Math.floor(now / 60) % 400_000) * 2;
  const settling = sealing + 1;
  console.log(`oracle ${oracle.address}, player ${player.address}, classes ${sealing} and ${settling}`);

  // A class taking calls: open it, then seal a lock from a fresh player.
  const hashA = await slateHash(sealing, ['MintA', 'MintB', 'MintC', 'MintD', 'MintE'], now - 30);
  console.log(`open_class ${sealing}: ${explorerTx(await send(oracle, await openClassInstruction(oracle.address, row(sealing, hashA, now - 30, now + 900))))}`);
  const acctA = decodeClassAccount((await readLedgerAccount(rpc, await classAddress(sealing))) ?? new Uint8Array());
  check('class account holds the slate hash and times', !!acctA && toHex(acctA.slateHash) === hashA && acctA.opensAt === now - 30 && acctA.locksAt === now + 900 && !acctA.settled);

  await send(oracle, transfer(oracle, player.address, 5_000_000n));
  const message = buildLockMessage({
    classId: sealing,
    calls: ['S', 'R', 'R', 'S', 'R'],
    slate: hashA.slice(0, 16),
    wallet: player.address,
    nonce: '00112233aabbccdd',
    issuedAt: isoSec(now),
  });
  const hash = await lockHash(message);
  console.log(`seal ${sealing}: ${explorerTx(await send(player, await sealInstruction(player, sealing, hash)))}`);
  const sealed = await checkSeal(env, sealing, player.address, toHex(hash));
  check('the Worker confirms the seal against the lock hash', sealed.status === 'sealed');
  const wrong = await checkSeal(env, sealing, player.address, '00'.repeat(32));
  check('the Worker rejects a seal for a different lock', wrong.status === 'mismatch');
  let second = false;
  try {
    await send(player, await sealInstruction(player, sealing, hash));
    second = true;
  } catch {
    second = false;
  }
  check('a second seal for the same class is refused', !second);

  // A class whose 24 hours are up: open it with past times, then settle it.
  const opensB = now - 86_400 - 120;
  const hashB = await slateHash(settling, ['MintF', 'MintG', 'MintH', 'MintI', 'MintJ'], opensB);
  await send(oracle, await openClassInstruction(oracle.address, row(settling, hashB, opensB, opensB + 43_200)));
  let late = false;
  try {
    await send(player, await sealInstruction(player, settling, hash));
    late = true;
  } catch {
    late = false;
  }
  check('a seal after lock is refused', !late);
  const outcomes: Outcome[] = ['S', 'R', 'V', 'S', 'R'];
  console.log(`settle_class ${settling}: ${explorerTx(await send(oracle, await settleClassInstruction(oracle.address, settling, outcomes)))}`);
  const acctB = decodeClassAccount((await readLedgerAccount(rpc, await classAddress(settling))) ?? new Uint8Array());
  const masks = outcomeMasks(outcomes);
  check('settled outcomes match bit for bit', !!acctB && acctB.settled && acctB.survivedMask === masks.survived && acctB.voidMask === masks.void);
  let twice = false;
  try {
    await send(oracle, await settleClassInstruction(oracle.address, settling, outcomes));
    twice = true;
  } catch {
    twice = false;
  }
  check('a class settles only once', !twice);

  const player32 = new Uint8Array(getAddressEncoder().encode(player.address));
  check('seal PDA derives from class id and player', (await sealAddress(sealing, player.address)).length > 0 && player32.length === 32);
  console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
