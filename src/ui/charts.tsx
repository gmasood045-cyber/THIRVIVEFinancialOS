import { useId } from 'react'
import type { Minor } from '../core/types.ts'

export interface Series {
  id: string
  values: number[]
  color: string
  dash?: string
  width?: number
  label: string
}

/** Accessible SVG line chart: daily cash paths with reserve line, zero line and selected-day marker. */
export function LineChart({ series, reserve, marker, height = 150, band, labels, onPick }: { series: Series[]; reserve?: Minor; marker?: number; height?: number; band?: { lo: number[]; hi: number[]; color: string }; labels?: string[]; onPick?: (i: number) => void }) {
  const id = useId()
  const W = 600
  const all = series.flatMap((s) => s.values).concat(reserve ?? 0, 0, ...(band ? [...band.lo, ...band.hi] : []))
  const mn = Math.min(...all)
  const mx = Math.max(...all)
  const n = Math.max(...series.map((s) => s.values.length))
  const x = (i: number) => (i / Math.max(1, n - 1)) * W
  const y = (v: number) => height - 8 - ((v - mn) / Math.max(1, mx - mn)) * (height - 18)
  const pts = (vs: number[]) => vs.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={series.map((s) => s.label).join(', ')} onClick={onPick ? (e) => {
      const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
      onPick(Math.round(((e.clientX - r.left) / r.width) * (n - 1)))
    } : undefined}>
      <defs>
        <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={series[0]?.color} stopOpacity="0.28" />
          <stop offset="1" stopColor={series[0]?.color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {band && <polygon points={`${pts(band.hi)} ${band.lo.map((v, i) => `${x(band.lo.length - 1 - i)},${y(band.lo[band.lo.length - 1 - i])}`).join(' ')}`} fill={band.color} opacity="0.16" />}
      {mn < 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="#EF6969" strokeOpacity="0.5" strokeDasharray="2 4" />}
      {reserve !== undefined && <line x1="0" x2={W} y1={y(reserve)} y2={y(reserve)} stroke="#E8B75A" strokeDasharray="5 4" strokeWidth="1.2" />}
      {series[0] && <polygon points={`0,${height} ${pts(series[0].values)} ${x(series[0].values.length - 1)},${height}`} fill={`url(#g${id})`} />}
      {series.map((s) => (
        <polyline key={s.id} points={pts(s.values)} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dash} strokeLinejoin="round" />
      ))}
      {marker !== undefined && marker >= 0 && marker < n && <line x1={x(marker)} x2={x(marker)} y1="0" y2={height} stroke="#65DDE6" strokeWidth="1.2" />}
      {labels && labels.map((l, i) => (i % Math.ceil(labels.length / 6) === 0 ? <text key={i} x={x(i)} y={height - 1} fontSize="9" fill="#5d708d">{l}</text> : null))}
    </svg>
  )
}

export function BarChart({ values, labels, reserve, height = 140, faded = [], unknown = [] }: { values: number[]; labels: string[]; reserve?: number; height?: number; faded?: boolean[]; unknown?: boolean[] }) {
  const W = 600
  const mn = Math.min(0, ...values, reserve ?? 0)
  const mx = Math.max(...values, reserve ?? 0, 1)
  const y = (v: number) => height - 16 - ((v - mn) / Math.max(1, mx - mn)) * (height - 24)
  const bw = W / values.length
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label="Period-end cash">
      {reserve !== undefined && <line x1="0" x2={W} y1={y(reserve)} y2={y(reserve)} stroke="#E8B75A" strokeDasharray="5 4" />}
      {values.map((v, i) => (
        <g key={i}>
          <rect x={i * bw + 3} y={Math.min(y(v), y(0))} width={bw - 6} height={Math.max(1, Math.abs(y(v) - y(0)))} rx="2.5" fill={v < 0 ? '#EF6969' : reserve !== undefined && v < reserve ? '#F08B46' : '#35CDA2'} opacity={faded[i] ? 0.45 : 0.95} stroke={unknown[i] ? '#A98BFF' : 'none'} strokeDasharray="3 2" />
          <text x={i * bw + bw / 2} y={height - 3} fontSize="9" textAnchor="middle" fill="#5d708d">
            {labels[i]}
          </text>
        </g>
      ))}
    </svg>
  )
}

export function Donut({ parts, size = 92, center }: { parts: { v: number; c: string; l: string }[]; size?: number; center?: string }) {
  const r = size / 2 - 8
  const C = 2 * Math.PI * r
  const tot = parts.reduce((a, p) => a + p.v, 0) || 1
  let off = 0
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={parts.map((p) => `${p.l} ${p.v}%`).join(', ')}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="10" />
      {parts.map((p) => {
        const len = (p.v / tot) * C
        const el = <circle key={p.l} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.c} strokeWidth="10" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        off += len
        return el
      })}
      {center && <text x="50%" y="54%" textAnchor="middle" fontSize="15" fontWeight="800" fill="#EAF5FF">{center}</text>}
    </svg>
  )
}
