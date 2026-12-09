// The Graduates API: base URL, session store and typed requests. The app never calls CoinGecko;
// every figure comes from this API, which reads CoinGecko on a fixed schedule.

import type {
  BoardPeriod,
  ClassView,
  CurrentClassResponse,
  League,
  LeaderboardResponse,
  LockResponse,
  MyLock,
  NonceResponse,
  PracticeResponse,
  PushRegisterBody,
  PushSettings,
  PushTestResponse,
  SeekerStatus,
  SessionResponse,
} from '@graduates/shared'
import { useStore } from '@nanostores/react'
import Constants from 'expo-constants'
import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

export const API_URL: string =
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ??
  'https://graduates-api.vigneshchaturvedi.workers.dev'

// Session

export type Session = SessionResponse

const storage = createMMKV({ id: 'graduates-session' })
const SESSION_KEY = 'session'

function loadSession(): Session | null {
  try {
    const raw = storage.getString(SESSION_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Session
    return s.expiresAt * 1000 > Date.now() ? s : null
  } catch {
    return null
  }
}

export const $session = atom<Session | null>(loadSession())

export function setSession(session: Session | null) {
  if (session) storage.set(SESSION_KEY, JSON.stringify(session))
  else storage.remove(SESSION_KEY)
  $session.set(session)
}

export const useSession = () => useStore($session)

// Requests

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

async function request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const session = $session.get()
  const headers: Record<string, string> = { accept: 'application/json' }
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (session) headers.authorization = `Bearer ${session.token}`
  let res: Response
  try {
    res = await fetch(API_URL + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach Graduates. Check your connection and try again.')
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
  if (!res.ok) {
    if (res.status === 401 && data.code === 'no_session') setSession(null)
    throw new ApiError(res.status, data.code ?? 'http_error', data.error ?? `Request failed (${res.status})`)
  }
  return data as T
}

export type Sources = {
  attribution: { text: string; url: string; pools: string }
  labels: string
  endpoints: { endpoint: string; usedFor: string; shownIn: string }[]
  rules: { version: number; houseThreshold: number; rug: string; moon: string }
  ledger: { program: string; cluster: string }
}

export type MeResponse = {
  wallet: string
  since: number | null
  skrName: string | null
  seeker: boolean
  seekerLeague?: SeekerStatus
  streakDays: number
  totals: Partial<Record<'classes' | 'points' | 'correct' | 'wins' | 'ties' | 'losses' | 'perfects', number>>
  history: {
    classId: number
    calls: string
    lockedAt: number
    multiplier: number
    sealSig: string | null
    correct: number | null
    houseCorrect: number | null
    vsHouse: number | null
    points: number | null
  }[]
}

export type SealResponse = { lock: MyLock } | { pending: true }
export type DripResponse = { ok: true; sig: string | null; lamports: string; note?: string }

export const api = {
  currentClass: () => request<CurrentClassResponse>('GET', '/v1/class/current'),
  classById: (id: number) => request<ClassView>('GET', `/v1/class/${id}`),
  practice: () => request<PracticeResponse>('GET', '/v1/practice'),
  sources: () => request<Sources>('GET', '/v1/sources'),
  me: () => request<MeResponse>('GET', '/v1/me'),
  nonce: (purpose: 'signin' | 'lock' | 'claim') => request<NonceResponse>('POST', '/v1/auth/nonce', { purpose }),
  siws: (body: { address: string; signedMessage: string; signature: string }) =>
    request<SessionResponse>('POST', '/v1/auth/siws', body),
  lock: (id: number, body: { message: string; signature: string }) =>
    request<LockResponse>('POST', `/v1/class/${id}/lock`, body),
  seal: (id: number, body: { signature?: string }) => request<SealResponse>('POST', `/v1/class/${id}/seal`, body),
  drip: () => request<DripResponse>('POST', '/v1/drip', {}),
  leaderboard: (q: { league: League; period: BoardPeriod; ref?: number | null }) => {
    const ref = q.ref === null || q.ref === undefined ? '' : `&${q.period === 'class' ? 'class' : 'week'}=${q.ref}`
    return request<LeaderboardResponse>('GET', `/v1/leaderboard?league=${q.league}&period=${q.period}${ref}`)
  },
  push: () => request<PushSettings>('GET', '/v1/push'),
  pushRegister: (body: PushRegisterBody) => request<PushSettings>('POST', '/v1/push/register', body),
  pushSettings: (body: Omit<PushRegisterBody, 'token'>) => request<PushSettings>('POST', '/v1/push/settings', body),
  pushOff: () => request<PushSettings>('DELETE', '/v1/push'),
  pushTest: () => request<PushTestResponse>('POST', '/v1/push/test', {}),
  seeker: () => request<SeekerStatus>('GET', '/v1/seeker'),
  deleteMe: () => request<{ deleted: true }>('DELETE', '/v1/me'),
  seekerVerify: () => request<SeekerStatus>('POST', '/v1/seeker/verify', {}),
}

/** Plain words for errors from the API, the wallet or the network. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message
  const message = e instanceof Error ? e.message : String(e)
  if (/ConnectionFailed|no wallet|not found.*wallet|ActivityNotFound/i.test(message)) {
    return 'No wallet answered. Open a Solana wallet app on this phone and try again.'
  }
  if (/declin|reject|cancel|CancellationException|User denied/i.test(message))
    return 'The wallet request was cancelled.'
  return message.length > 160 ? `${message.slice(0, 157)}...` : message
}
