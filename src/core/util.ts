// Pure helpers: calendar (UTC, never the wall clock), money, hashing, seeded randomness.
import type { ISODate, Minor } from './types.ts'

const DAY = 86_400_000

export function toUTC(d: ISODate): number {
  const [y, m, dd] = d.split('-').map(Number)
  return Date.UTC(y, m - 1, dd)
}
export const addDays = (d: ISODate, n: number): ISODate => new Date(toUTC(d) + n * DAY).toISOString().slice(0, 10)
/** a − b in whole days. */
export const diffDays = (a: ISODate, b: ISODate): number => Math.round((toUTC(a) - toUTC(b)) / DAY)
export const weekOfDay = (day: number): number => Math.floor((day - 1) / 7) + 1
export const phaseOfWeek = (w: number): 'operational' | 'early_warning' | 'preparation' => (w <= 4 ? 'operational' : w <= 8 ? 'early_warning' : 'preparation')
export function addMonths(d: ISODate, n: number): ISODate {
  const [y, m, dd] = d.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  t.setUTCDate(Math.min(dd, last))
  return t.toISOString().slice(0, 10)
}
export const monthStart = (d: ISODate): ISODate => d.slice(0, 8) + '01'
export const monthKey = (d: ISODate): string => d.slice(0, 7)
export const maxDate = (a: ISODate, b: ISODate): ISODate => (a > b ? a : b)
export const minDate = (a: ISODate, b: ISODate): ISODate => (a < b ? a : b)

export const egp = (major: number): Minor => Math.round(major * 100)
export const toMajor = (m: Minor): number => m / 100
export const sum = (xs: number[]): number => xs.reduce((s, x) => s + x, 0)
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** Deterministic JSON with sorted keys, used for hashing snapshots and action payloads. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null)
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']'
  const o = v as Record<string, unknown>
  return (
    '{' +
    Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + stableStringify(o[k]))
      .join(',') +
    '}'
  )
}

export function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

// Synchronous SHA-256 (FIPS 180-4), reused from Design 3 governance/sha256.ts.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

export function sha256(message: string): string {
  const bytes = new TextEncoder().encode(message)
  const len = bytes.length
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6)
  padded.set(bytes)
  padded[len] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000))
  view.setUint32(padded.length - 4, (len * 8) >>> 0)
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const W = new Uint32Array(64)
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4)
    for (let i = 16; i < 64; i++) {
      const w15 = W[i - 15]
      const w2 = W[i - 2]
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3)
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10)
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7]
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    H[0] = (H[0] + a) >>> 0
    H[1] = (H[1] + b) >>> 0
    H[2] = (H[2] + c) >>> 0
    H[3] = (H[3] + d) >>> 0
    H[4] = (H[4] + e) >>> 0
    H[5] = (H[5] + f) >>> 0
    H[6] = (H[6] + g) >>> 0
    H[7] = (H[7] + h) >>> 0
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('')
}

export const hashOf = (v: unknown): string => sha256(stableStringify(v))
export const shortHash = (h: string): string => h.slice(0, 10)

// Seeded PRNG + distributions (from Design 3 engine/prng.ts). CORE never calls Math.random.
export type Rng = () => number
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function hashSeed(str: string, seed = 0): number {
  let h = 2166136261 ^ seed
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
export function normal(rng: Rng): number {
  let u = 0
  while (u === 0) u = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng())
}
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  const idx = clamp((sorted.length - 1) * p, 0, sorted.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo)
}

/** Locale-aware money formatting for narration and UI. Never prints unknown values as zero: pass null for unknown. */
export function fmtMoney(m: Minor | null | undefined, opts: { locale?: string; currency?: string; compact?: boolean; sign?: boolean; unknown?: string } = {}): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return opts.unknown ?? 'Unknown'
  const locale = opts.locale === 'ar' ? 'ar-EG' : 'en-US'
  const v = m / 100
  const abs = Math.abs(v)
  let body: string
  if (opts.compact && abs >= 1000) {
    body = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: abs >= 1e6 ? 2 : abs >= 100000 ? 0 : 1 }).format(abs)
  } else body = new Intl.NumberFormat(locale, { maximumFractionDigits: Number.isInteger(v) ? 0 : 2, minimumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(abs)
  const cur = opts.currency ?? 'EGP'
  const sign = v < 0 ? '−' : opts.sign && v > 0 ? '+' : ''
  return opts.locale === 'ar' ? `${sign}${body} ${cur === 'EGP' ? 'ج.م' : cur}` : `${sign}${cur} ${body}`
}

export function fmtDate(d: ISODate, locale = 'en', style: 'short' | 'long' = 'short'): string {
  const dt = new Date(toUTC(d))
  return dt.toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', ...(style === 'long' ? { year: 'numeric' } : {}), timeZone: 'UTC' })
}
