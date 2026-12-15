// Queries and wallet flows for the game: sign in with a server nonce, lock calls with a signed
// message, and seal the lock on devnet. Every wallet request goes through Mobile Wallet Adapter.

import {
  APP_ORIGIN,
  LEDGER_PROGRAM_ID,
  SIGN_IN_DOMAIN,
  SIGN_IN_STATEMENT,
  SYSTEM_PROGRAM_ID,
  buildLockMessage,
  classSeeds,
  fromHex,
  isoSec,
  sealData,
  sealSeeds,
  toBase64,
  type BoardPeriod,
  type Call,
  type ClassView,
  type League,
  type MyLock,
} from '@graduates/shared'
import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  createTransactionMessage,
  getAddressDecoder,
  getAddressEncoder,
  getBase58Decoder,
  getBase64Encoder,
  getProgramDerivedAddress,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Instruction,
} from '@solana/kit'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { transact, useMobileWallet } from '@wallet-ui/react-native-kit'

import { $session, api, ApiError, setSession, useSession } from '@/features/api/api'
import { SEAL_CHAIN, WALLET_CHAIN, WALLET_IDENTITY } from '@/features/core/data-access/wallet-identity'
import { forgetPushOnSignOut } from '@/features/push/data-access'
import { rememberRegistered } from '@/features/push/push'
import { clearWidgetData } from '@/widget/widget-data'
import { refreshWidgets } from '@/widget/widget-task-handler'

// Queries

export const queryKeys = {
  boards: ['boards'] as const,
  current: ['class', 'current'] as const,
  class: (id: number) => ['class', id] as const,
  practice: ['practice'] as const,
  me: ['me'] as const,
  sources: ['sources'] as const,
}

export function useLeaderboard(league: League, period: BoardPeriod, ref: number | null) {
  const session = useSession()
  return useQuery({
    queryKey: [...queryKeys.boards, league, period, ref, session?.wallet ?? null],
    queryFn: () => api.leaderboard({ league, period, ref }),
    refetchInterval: 120_000,
    placeholderData: keepPreviousData,
  })
}

export function useCurrentClass() {
  const session = useSession()
  return useQuery({
    queryKey: [...queryKeys.current, session?.wallet ?? null],
    queryFn: api.currentClass,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  })
}

export function useClass(id: number) {
  const session = useSession()
  return useQuery({
    queryKey: [...queryKeys.class(id), session?.wallet ?? null],
    queryFn: () => api.classById(id),
    enabled: Number.isFinite(id) && id > 0,
    placeholderData: keepPreviousData,
  })
}

export function usePractice() {
  return useQuery({ queryKey: queryKeys.practice, queryFn: api.practice, staleTime: Infinity })
}

export function useMe() {
  const session = useSession()
  return useQuery({ queryKey: [...queryKeys.me, session?.wallet ?? null], queryFn: api.me, enabled: !!session })
}

export function useSources() {
  return useQuery({ queryKey: queryKeys.sources, queryFn: api.sources, staleTime: Infinity })
}

// Sign in

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const BASE64URL = /^[A-Za-z0-9_-]{16,}$/

/**
 * Mobile Wallet Adapter returns sign-in results as base64 strings, and @wallet-ui/react-native-kit
 * turns those strings into bytes with TextEncoder, so the "bytes" are often base64 text. Send the
 * wallet's base64 as it is in that case, and encode real bytes otherwise.
 */
function walletBytesAsBase64(bytes: Uint8Array, rawLength?: number): string {
  if (rawLength !== undefined && bytes.length === rawLength) return toBase64(bytes)
  const text = new TextDecoder().decode(bytes)
  if (bytes.length % 4 === 0 && BASE64.test(text)) return text
  // Wallets that sign without echoing the message get it back from the adapter as base64url text.
  if (BASE64URL.test(text)) {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
    return b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  }
  return toBase64(bytes)
}

/**
 * One wallet prompt: Sign In With Solana over a nonce the API issued. The API checks the domain,
 * address, nonce, times and signature, then returns a 30-day session.
 */
export function useSignIn() {
  const wallet = useMobileWallet()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { nonce } = await api.nonce('signin')
      // Start from a clean connection. A token kept from an earlier attempt makes the wallet adapter
      // reauthorize silently, which skips the sign-in step (seen with Phantom after a failed try).
      await wallet.disconnect().catch(() => undefined)
      const now = new Date()
      // Domain, uri and chain match what the wallet was told (wallet-identity.ts); wallets compare them.
      const out = await wallet.signIn({
        domain: SIGN_IN_DOMAIN,
        statement: SIGN_IN_STATEMENT,
        uri: APP_ORIGIN,
        version: '1',
        chainId: WALLET_CHAIN,
        nonce,
        issuedAt: now.toISOString(),
        expirationTime: new Date(now.getTime() + 5 * 60_000).toISOString(),
        ...(wallet.account ? { address: wallet.account.address } : {}),
      })
      const session = await api.siws({
        address: out.account.address,
        signedMessage: walletBytesAsBase64(out.signedMessage),
        signature: walletBytesAsBase64(out.signature, 64),
      })
      setSession(session)
      return session
    },
    onSuccess: () => {
      void qc.invalidateQueries()
      // A Seeker owner is placed in the Seeker league without having to ask; the server decides.
      api
        .seekerVerify()
        .catch(() => undefined)
        .finally(() => {
          void qc.invalidateQueries({ queryKey: queryKeys.me })
          void qc.invalidateQueries({ queryKey: queryKeys.boards })
        })
      void refreshWidgets().catch(() => undefined)
    },
  })
}

/**
 * Deletes everything the server holds about this wallet, then what this phone keeps about it: the
 * session, the push registration and the widget's last read. Seals on Solana stay where they are.
 */
export function useDeleteMyData() {
  const wallet = useMobileWallet()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      await api.deleteMe()
      rememberRegistered(null)
      clearWidgetData()
      setSession(null)
      await wallet.disconnect().catch(() => undefined)
    },
    onSuccess: () => {
      qc.clear()
      void refreshWidgets().catch(() => undefined)
    },
  })
}

/** Checks the signed-in wallet for a Seeker Genesis Token on mainnet, through the API. */
export function useSeekerVerify() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: api.seekerVerify,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.me })
      void qc.invalidateQueries({ queryKey: queryKeys.boards })
    },
  })
}

export function useSignOut() {
  const wallet = useMobileWallet()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      await forgetPushOnSignOut()
      setSession(null)
      await wallet.disconnect().catch(() => undefined)
    },
    onSuccess: () => {
      void qc.invalidateQueries()
      void refreshWidgets().catch(() => undefined)
    },
  })
}

// Lock

/** A wallet signs 64 bytes, or returns the message with the signature appended; keep the signature. */
function signatureFrom(signed: Uint8Array, message: Uint8Array): Uint8Array {
  if (signed.length === 64) return signed
  if (signed.length === message.length + 64) return signed.slice(message.length)
  return signed.slice(-64)
}

export function useLock(cls: ClassView | null) {
  const wallet = useMobileWallet()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (calls: Call[]): Promise<MyLock> => {
      if (!cls) throw new Error('No class is open.')
      // Read the session now: sign-in may have finished a moment ago, after this hook rendered.
      const session = $session.get()
      if (!session) throw new Error('Sign in before locking your calls.')
      const { nonce } = await api.nonce('lock')
      const message = buildLockMessage({
        classId: cls.id,
        calls,
        slate: cls.slate,
        wallet: session.wallet,
        nonce,
        issuedAt: isoSec(Math.floor(Date.now() / 1000)),
      })
      const bytes = new TextEncoder().encode(message)
      const signed = await wallet.signMessages(bytes)
      const res = await api.lock(cls.id, { message, signature: toBase64(signatureFrom(signed, bytes)) })
      return res.lock
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['class'] })
      // Me (streak, history) and the boards change with a lock too.
      void qc.invalidateQueries({ queryKey: queryKeys.me })
      void qc.invalidateQueries({ queryKey: queryKeys.boards })
      void refreshWidgets().catch(() => undefined)
    },
  })
}

// Seal

const PROGRAM = address(LEDGER_PROGRAM_ID)
const SYSTEM = address(SYSTEM_PROGRAM_ID)
/** A seal account costs about 0.0015 SOL of rent plus the fee; below this, ask the drip first. */
const SEAL_MIN_LAMPORTS = 2_500_000n

async function sealInstruction(classId: number, player: string, lockHashHex: string): Promise<Instruction> {
  const hash = fromHex(lockHashHex)
  if (!hash || hash.length !== 32) throw new Error('This lock has no hash to seal.')
  const playerBytes = new Uint8Array(getAddressEncoder().encode(address(player)))
  const [classPda] = await getProgramDerivedAddress({ programAddress: PROGRAM, seeds: classSeeds(classId) })
  const [sealPda] = await getProgramDerivedAddress({ programAddress: PROGRAM, seeds: sealSeeds(classId, playerBytes) })
  return {
    programAddress: PROGRAM,
    accounts: [
      { address: address(player), role: AccountRole.WRITABLE_SIGNER },
      { address: classPda, role: AccountRole.READONLY },
      { address: sealPda, role: AccountRole.WRITABLE },
      { address: SYSTEM, role: AccountRole.READONLY },
    ],
    data: sealData(classId, hash),
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A wallet account address, which Mobile Wallet Adapter sends in base64, as a Solana address. */
function addressFromBase64(encoded: string): string {
  return getAddressDecoder().decode(getBase64Encoder().encode(encoded))
}

/**
 * Optional: writes the lock's hash to the ledger program on devnet from the player's wallet.
 * Tops the wallet up from the drip when it cannot pay the rent, then waits for the API to confirm.
 */
export function useSeal(cls: ClassView | null) {
  const wallet = useMobileWallet()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (lock: MyLock): Promise<MyLock> => {
      const session = $session.get()
      if (!cls || !session) throw new Error('Sign in and lock first.')
      // Already on chain (a retry after a slow confirmation, or sealed from another session)? Then just record it.
      const before = await api.seal(cls.id, {}).catch(() => null)
      if (before && 'lock' in before) return before.lock
      const account = wallet.account
      if (!account || account.address !== session.wallet) {
        throw new Error('Your wallet changed since you signed in. Sign in again with the wallet that locked.')
      }
      const rpc = wallet.client.rpc
      const { value: balance } = await rpc.getBalance(account.address, { commitment: 'confirmed' }).send()
      if (balance < SEAL_MIN_LAMPORTS) {
        const drip = await api.drip()
        if (drip.sig) {
          for (let i = 0; i < 20; i += 1) {
            await sleep(1500)
            const { value } = await rpc.getBalance(account.address, { commitment: 'confirmed' }).send()
            if (value >= SEAL_MIN_LAMPORTS) break
          }
        }
      }
      const {
        context: { slot: minContextSlot },
        value: latestBlockhash,
      } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
      const ix = await sealInstruction(cls.id, account.address, lock.lockHash)
      const message = pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayer(account.address, m),
        (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
        (m) => appendTransactionMessageInstruction(ix, m),
      )
      // Sign-in and locks ask wallets for mainnet; the seal opens its own session on devnet, so the
      // wallet sends it there. The wallet must be on devnet for this (Phantom: Testnet Mode).
      let requested = false
      let sent: Uint8Array | undefined
      try {
        ;[sent] = await transact(async (mwa) => {
          const auth = await mwa.authorize({ chain: SEAL_CHAIN, identity: WALLET_IDENTITY })
          const mine = auth.accounts.some((a) => addressFromBase64(a.address) === account.address)
          if (!mine) {
            throw new Error(
              'Your wallet gave a different account on devnet, so it cannot seal this lock. Seal from the account you locked with.',
            )
          }
          requested = true
          return await mwa.signAndSendTransactions({ minContextSlot: Number(minContextSlot), transactions: [message] })
        })
      } catch (e) {
        // A wallet can send the transaction and still lose the connection back to the app (Solflare
        // did, after its backup reminder). Look on chain before calling the seal failed.
        if (requested) {
          for (let i = 0; i < 6; i += 1) {
            await sleep(2500)
            const res = await api.seal(cls.id, {}).catch(() => null)
            if (res && 'lock' in res) return res.lock
          }
        }
        throw e
      }
      if (!sent) throw new Error('The wallet sent no transaction. Try again.')
      const signature = getBase58Decoder().decode(sent)
      // The transaction is out; a brief RPC outage while it lands should not read as a failed seal.
      for (let i = 0; i < 20; i += 1) {
        const res = await api.seal(cls.id, { signature }).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 503) return null
          throw e
        })
        if (res && 'lock' in res) return res.lock
        await sleep(2000)
      }
      throw new Error('The seal was sent but has not landed yet. Pull to refresh in a minute.')
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['class'] })
      void qc.invalidateQueries({ queryKey: queryKeys.me })
    },
  })
}
