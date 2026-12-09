// The graduates_ledger program's addresses, seeds, account layouts and instruction data.
// Must match programs/ledger/src/lib.rs. Account metas, in order, for each instruction:
//   init_config   admin (writable, signer), config (writable), system program
//   open_class    oracle (writable, signer), config, class (writable), system program
//   seal          player (writable, signer), class, seal (writable), system program
//   settle_class  oracle (signer), config, class (writable)
//   close_seal    player (writable, signer), class, seal (writable)
//   set_oracle    admin (signer), config (writable)

import { concat, i64le, u32le, utf8 } from './bytes';

export const LEDGER_PROGRAM_ID = 'HiSGzWS9xzccUCWNtL1AXoLNepDuqd5Xb6CToEqbjXgs';
export const LEDGER_ADMIN = 'CvipZoidrT66fhw68PsmyZGcMdS3tsY18dbv163e9Wuh';
export const LEDGER_CLUSTER = 'devnet';
export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';

export const SEED_CONFIG = utf8('config');
export const SEED_CLASS = utf8('class');
export const SEED_SEAL = utf8('seal');

/** Seeds for the PDAs; derive them with the program id (for example with @solana/kit's getProgramDerivedAddress). */
export const configSeeds = (): Uint8Array[] => [SEED_CONFIG];
export const classSeeds = (classId: number): Uint8Array[] => [SEED_CLASS, u32le(classId)];
/** `player` is the 32-byte public key. */
export const sealSeeds = (classId: number, player: Uint8Array): Uint8Array[] => [SEED_SEAL, u32le(classId), player];

export const IX = {
  initConfig: 0,
  openClass: 1,
  seal: 2,
  settleClass: 3,
  closeSeal: 4,
  setOracle: 5,
} as const;

export const LEDGER_ERRORS = [
  'NotAdmin',
  'NotOracle',
  'BadAddress',
  'AlreadyInitialized',
  'InvalidTimes',
  'SealWindowClosed',
  'AlreadySettled',
  'TooEarlyToSettle',
  'InvalidOutcomes',
  'NotSettled',
  'TooEarlyToClose',
  'WrongAccount',
  'BadAccountData',
] as const;

export const CONFIG_LAYOUT = { len: 35, disc: 1, oracle: 2, bump: 34 } as const;
export const CLASS_LAYOUT = {
  len: 58,
  disc: 2,
  id: 2,
  slateHash: 6,
  opensAt: 38,
  locksAt: 46,
  outcomes: 54,
  voidMask: 55,
  settled: 56,
  bump: 57,
} as const;
export const SEAL_LAYOUT = { len: 79, disc: 3, player: 2, classId: 34, lockHash: 38, sealedAt: 70, bump: 78 } as const;

function need32(name: string, b: Uint8Array): Uint8Array {
  if (b.length !== 32) throw new Error(`${name} must be 32 bytes, got ${b.length}`);
  return b;
}

export const initConfigData = (oracle: Uint8Array): Uint8Array =>
  concat(Uint8Array.of(IX.initConfig), need32('oracle', oracle));

export const openClassData = (classId: number, slateHash: Uint8Array, opensAt: number, locksAt: number): Uint8Array =>
  concat(Uint8Array.of(IX.openClass), u32le(classId), need32('slate hash', slateHash), i64le(opensAt), i64le(locksAt));

export const sealData = (classId: number, lockHash: Uint8Array): Uint8Array =>
  concat(Uint8Array.of(IX.seal), u32le(classId), need32('lock hash', lockHash));

export const settleClassData = (classId: number, survivedMask: number, voidMask: number): Uint8Array =>
  concat(Uint8Array.of(IX.settleClass), u32le(classId), Uint8Array.of(survivedMask & 0x1f, voidMask & 0x1f));

export const closeSealData = (classId: number): Uint8Array => concat(Uint8Array.of(IX.closeSeal), u32le(classId));

export const setOracleData = (oracle: Uint8Array): Uint8Array =>
  concat(Uint8Array.of(IX.setOracle), need32('oracle', oracle));

export type ClassAccount = {
  id: number;
  slateHash: Uint8Array;
  opensAt: number;
  locksAt: number;
  survivedMask: number;
  voidMask: number;
  settled: boolean;
};

export type SealAccount = {
  player: Uint8Array;
  classId: number;
  lockHash: Uint8Array;
  sealedAt: number;
};

const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);

export function decodeClassAccount(d: Uint8Array): ClassAccount | null {
  if (d.length !== CLASS_LAYOUT.len || d[0] !== CLASS_LAYOUT.disc) return null;
  const v = view(d);
  return {
    id: v.getUint32(CLASS_LAYOUT.id, true),
    slateHash: d.slice(CLASS_LAYOUT.slateHash, CLASS_LAYOUT.slateHash + 32),
    opensAt: Number(v.getBigInt64(CLASS_LAYOUT.opensAt, true)),
    locksAt: Number(v.getBigInt64(CLASS_LAYOUT.locksAt, true)),
    survivedMask: d[CLASS_LAYOUT.outcomes] as number,
    voidMask: d[CLASS_LAYOUT.voidMask] as number,
    settled: d[CLASS_LAYOUT.settled] === 1,
  };
}

export function decodeSealAccount(d: Uint8Array): SealAccount | null {
  if (d.length !== SEAL_LAYOUT.len || d[0] !== SEAL_LAYOUT.disc) return null;
  const v = view(d);
  return {
    player: d.slice(SEAL_LAYOUT.player, SEAL_LAYOUT.player + 32),
    classId: v.getUint32(SEAL_LAYOUT.classId, true),
    lockHash: d.slice(SEAL_LAYOUT.lockHash, SEAL_LAYOUT.lockHash + 32),
    sealedAt: Number(v.getBigInt64(SEAL_LAYOUT.sealedAt, true)),
  };
}

export const explorerTx = (signature: string): string =>
  `https://explorer.solana.com/tx/${signature}?cluster=${LEDGER_CLUSTER}`;
export const explorerAccount = (address: string): string =>
  `https://explorer.solana.com/address/${address}?cluster=${LEDGER_CLUSTER}`;
