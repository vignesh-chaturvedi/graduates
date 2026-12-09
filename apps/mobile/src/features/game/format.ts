// Display formats for prices, money, counts, percentages and times.

const NA = 'n/a'
const SUBSCRIPT = '₀₁₂₃₄₅₆₇₈₉'

const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

/** $12.4K, $1.23M, $820 */
export function usd(v: number | null | undefined): string {
  if (!isNum(v)) return NA
  const a = Math.abs(v)
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}K`
  return `$${v.toFixed(0)}`
}

/** Token prices, with zeros after the point folded: $0.0₅123 */
export function price(v: number | null | undefined): string {
  if (!isNum(v)) return NA
  if (v >= 1) return `$${v.toFixed(2)}`
  if (v >= 0.001) return `$${v.toPrecision(3)}`
  const zeros = Math.floor(-Math.log10(v)) - 1
  const digits = Math.round(v * 10 ** (zeros + 4))
    .toString()
    .slice(0, 3)
  const sub = String(zeros)
    .split('')
    .map((d) => SUBSCRIPT[Number(d)])
    .join('')
  return `$0.0${sub}${digits}`
}

/** 1,234 or 12.3K */
export function count(v: number | null | undefined): string {
  if (!isNum(v)) return NA
  if (Math.abs(v) >= 100_000) return `${(v / 1000).toFixed(0)}K`
  if (Math.abs(v) >= 10_000) return `${(v / 1000).toFixed(1)}K`
  return Math.round(v).toLocaleString('en-US')
}

export function pct(v: number | null | undefined, digits = 1): string {
  return isNum(v) ? `${v.toFixed(digits)}%` : NA
}

export function signedPct(v: number | null | undefined, digits = 1): string {
  if (!isNum(v)) return NA
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`
}

/** A price ratio as change from T0: 0.62 becomes -38%. */
export function ratioChange(r: number | null | undefined): string {
  if (!isNum(r)) return NA
  const p = (r - 1) * 100
  return `${p >= 0 ? '+' : ''}${Math.abs(p) >= 100 ? p.toFixed(0) : p.toFixed(1)}%`
}

/** CoinGecko reports "no" when an authority is renounced. */
export function authority(v: string | null | undefined): string {
  if (v === null || v === undefined) return NA
  return v === 'no' ? 'Renounced' : 'Active'
}

/** 2h 05m, 42m, 18s */
export function duration(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  if (m > 0) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  return `${s}s`
}

/** Local time of a Unix timestamp, e.g. "Thu 18:30". */
export function localTime(sec: number): string {
  const d = new Date(sec * 1000)
  const day = d.toLocaleDateString('en-US', { weekday: 'short' })
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${day} ${time}`
}

export const utcTime = (sec: number): string => `${new Date(sec * 1000).toISOString().slice(11, 16)} UTC`

export const dexName = (dex: string | null | undefined): string => {
  switch (dex) {
    case 'pumpswap':
      return 'PumpSwap'
    case 'meteora-damm-v2':
      return 'Meteora DAMM v2'
    case 'meteora':
      return 'Meteora'
    case 'raydium':
      return 'Raydium'
    default:
      return dex ?? 'DEX unknown'
  }
}

export const shortAddress = (a: string): string => `${a.slice(0, 4)}...${a.slice(-4)}`

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The UTC calendar day of a Unix timestamp, e.g. "Mon 7 Dec". */
export function utcDate(sec: number): string {
  const d = new Date(sec * 1000)
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

/** The local calendar day and time of a Unix timestamp, e.g. "Sat 12 Dec, 06:30". */
export function localDateTime(sec: number): string {
  const d = new Date(sec * 1000)
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${time}`
}

