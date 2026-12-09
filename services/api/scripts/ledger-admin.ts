// Admin tasks for the graduates_ledger program on devnet, signed with the admin keypair.
//
//   npm run ledger -- status
//   npm run ledger -- init-config            # writes the oracle into the Config account (once)
//   npm run ledger -- fund-oracle 1.5        # moves SOL from the admin to the oracle
//   npm run ledger -- set-oracle <address>   # rotates the oracle
//   npm run ledger -- fund <address> 0.02    # sends devnet SOL from the admin (devnet only)
//   npm run ledger -- oracle-open <class>    # writes open_class from the API's class data, signed by the oracle
//   npm run ledger -- seal-status <class> <wallet>   # reads a player's Seal account
//
// oracle-open is the manual fallback when the Worker cannot reach devnet. ORACLE_KEYPAIR_PATH defaults
// to ~/.secrets/graduates/ledger-oracle.json.
//
// LEDGER_ADMIN_KEYPAIR (default ~/.secrets/graduates/ledger-admin.json) is a Solana CLI keypair file.
// ORACLE_ADDRESS defaults to the oracle below. SOLANA_RPC_URL defaults to public devnet.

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
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getProgramDerivedAddress,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type KeyPairSigner,
} from '@solana/kit';
import {
  CONFIG_LAYOUT,
  LEDGER_ADMIN,
  LEDGER_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  base58Encode,
  concat,
  configSeeds,
  fromBase64,
  initConfigData,
  setOracleData,
  u32le,
  explorerTx,
  decodeSealAccount,
  toHex,
} from '../../../packages/shared/src/index';
import { openClassInstruction, readLedgerAccount, sealAddress } from '../src/chain';
import type { ClassRow } from '../src/classes';

const DEFAULT_ORACLE = '687S1WrRfohrHzFeum3W8WXXiqiWShzQBqWZY7bnd9We';
const rpc = createSolanaRpc(process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com');
const PROGRAM = address(LEDGER_PROGRAM_ID);
const SYSTEM = address(SYSTEM_PROGRAM_ID);
const sol = (lamports: bigint) => `${Number(lamports) / 1e9} SOL`;

async function admin(): Promise<KeyPairSigner> {
  const path = process.env.LEDGER_ADMIN_KEYPAIR || join(homedir(), '.secrets/graduates/ledger-admin.json');
  const signer = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(path, 'utf8')) as number[]));
  if (signer.address !== LEDGER_ADMIN) throw new Error(`${path} is ${signer.address}, not the program admin ${LEDGER_ADMIN}`);
  return signer;
}

async function configAddress() {
  return (await getProgramDerivedAddress({ programAddress: PROGRAM, seeds: configSeeds() }))[0];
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

async function send(payer: KeyPairSigner, ix: Instruction): Promise<string> {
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
  const sig = getSignatureFromTransaction(signed);
  await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' }).send();
  for (let i = 0; i < 30; i += 1) {
    const { value } = await rpc.getSignatureStatuses([sig]).send();
    const s = value[0];
    if (s?.err) throw new Error(`${sig} failed: ${JSON.stringify(s.err, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`);
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return sig;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${sig} was not confirmed in 30 seconds`);
}

async function status() {
  const program = await rpc.getAccountInfo(PROGRAM, { encoding: 'base64' }).send();
  console.log(`program ${PROGRAM}: ${program.value ? `deployed, executable ${program.value.executable}` : 'not deployed'}`);
  const cfg = await configAddress();
  const acct = await rpc.getAccountInfo(cfg, { encoding: 'base64' }).send();
  if (acct.value && acct.value.owner === PROGRAM) {
    const d = fromBase64(acct.value.data[0]) as Uint8Array;
    const oracle = d.length === CONFIG_LAYOUT.len ? base58Encode(d.slice(CONFIG_LAYOUT.oracle, CONFIG_LAYOUT.oracle + 32)) : '?';
    console.log(`config ${cfg}: oracle ${oracle}`);
  } else {
    console.log(`config ${cfg}: not initialized`);
  }
  for (const [name, who] of [
    ['admin', LEDGER_ADMIN],
    ['oracle', process.env.ORACLE_ADDRESS || DEFAULT_ORACLE],
  ] as const) {
    const { value } = await rpc.getBalance(address(who)).send();
    console.log(`${name} ${who}: ${sol(value)}`);
  }
}

async function oracle(): Promise<KeyPairSigner> {
  const path = process.env.ORACLE_KEYPAIR_PATH || join(homedir(), '.secrets/graduates/ledger-oracle.json');
  return createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(path, 'utf8')) as number[]));
}

async function main() {
  const [cmd, arg, arg2] = process.argv.slice(2);
  if (/mainnet/i.test(process.env.SOLANA_RPC_URL ?? '')) throw new Error('this tool is for devnet only');
  if (!cmd || cmd === 'status') return status();
  if (cmd === 'seal-status') {
    const id = Number(arg);
    const at = await sealAddress(id, arg2 ?? '');
    const data = await readLedgerAccount(rpc, at);
    const seal = data ? decodeSealAccount(data) : null;
    if (!seal) return console.log(`seal ${at}: none`);
    console.log(`seal ${at}: class ${seal.classId}, player ${base58Encode(seal.player)}`);
    console.log(`  lock hash ${toHex(seal.lockHash)}, sealed at ${new Date(seal.sealedAt * 1000).toISOString()}`);
    return;
  }
  if (cmd === 'oracle-open') {
    const id = Number(arg);
    const api = process.env.API_URL || 'https://graduates-api.vigneshchaturvedi.workers.dev';
    const cls = (await (await fetch(`${api}/v1/class/${id}`)).json()) as { id?: number; slateHash?: string; opensAt?: number; locksAt?: number };
    if (cls.id !== id || !cls.slateHash || !cls.opensAt || !cls.locksAt) throw new Error(`class ${id} is not open on the API`);
    const signer = await oracle();
    const ix = await openClassInstruction(signer.address, { id, slate_hash: cls.slateHash, opens_at: cls.opensAt, locks_at: cls.locksAt } as ClassRow);
    console.log(`open_class ${id}: ${explorerTx(await send(signer, ix))}`);
    return;
  }
  const signer = await admin();
  if (cmd === 'init-config' || cmd === 'set-oracle') {
    const oracle = address(cmd === 'set-oracle' ? (arg ?? '') : process.env.ORACLE_ADDRESS || DEFAULT_ORACLE);
    const oracleBytes = new Uint8Array(getAddressEncoder().encode(oracle));
    const cfg = await configAddress();
    const ix: Instruction =
      cmd === 'init-config'
        ? {
            programAddress: PROGRAM,
            accounts: [
              { address: signer.address, role: AccountRole.WRITABLE_SIGNER },
              { address: cfg, role: AccountRole.WRITABLE },
              { address: SYSTEM, role: AccountRole.READONLY },
            ],
            data: initConfigData(oracleBytes),
          }
        : {
            programAddress: PROGRAM,
            accounts: [
              { address: signer.address, role: AccountRole.READONLY_SIGNER },
              { address: cfg, role: AccountRole.WRITABLE },
            ],
            data: setOracleData(oracleBytes),
          };
    console.log(`${cmd}: ${await send(signer, ix)}`);
    return status();
  }
  if (cmd === 'fund-oracle' || cmd === 'fund') {
    const to = cmd === 'fund' ? (arg ?? '') : process.env.ORACLE_ADDRESS || DEFAULT_ORACLE;
    const amount = BigInt(Math.round(Number((cmd === 'fund' ? arg2 : arg) ?? '1') * 1e9));
    if (amount <= 0n || amount > 2_000_000_000n) throw new Error('send between 0 and 2 SOL');
    const lamports = new Uint8Array(8);
    new DataView(lamports.buffer).setBigUint64(0, amount, true);
    const ix: Instruction = {
      programAddress: SYSTEM,
      accounts: [
        { address: signer.address, role: AccountRole.WRITABLE_SIGNER },
        { address: address(to), role: AccountRole.WRITABLE },
      ],
      data: concat(u32le(2), lamports),
    };
    console.log(`${cmd} ${to} ${sol(amount)}: ${await send(signer, ix)}`);
    return status();
  }
  throw new Error(`unknown command ${cmd}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  const ctx = (e as { context?: unknown; cause?: unknown }).context ?? (e as { cause?: unknown }).cause;
  if (ctx) console.error(JSON.stringify(ctx, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2).slice(0, 3000));
  process.exit(1);
});
