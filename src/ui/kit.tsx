import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Minor } from '../core/types.ts'
import { fmtDate, fmtMoney } from '../core/util.ts'
import { useStore } from '../state/store.ts'

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

export function useFmt() {
  const lang = useStore((s) => s.ui.lang)
  return {
    lang,
    money: (m: Minor | null | undefined, o: { compact?: boolean; sign?: boolean } = {}) => fmtMoney(m ?? null, { ...o, locale: lang, unknown: lang === 'ar' ? 'غير معروف' : 'Unknown' }),
    date: (d: string) => fmtDate(d, lang),
    num: (n: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(n),
  }
}

export type Tone = 'safe' | 'watch' | 'pressure' | 'critical' | 'cyan' | 'violet' | 'mut' | 'blue'
const TONE: Record<Tone, string> = {
  safe: 'bg-safe/15 text-safe border-safe/30',
  watch: 'bg-watch/15 text-watch border-watch/30',
  pressure: 'bg-pressure/15 text-pressure border-pressure/30',
  critical: 'bg-critical/15 text-critical border-critical/30',
  cyan: 'bg-cyan/12 text-cyan border-cyan/30',
  violet: 'bg-violet/15 text-violet border-violet/30',
  mut: 'bg-white/5 text-mut border-white/10',
  blue: 'bg-blue/15 text-[#8fb2ff] border-blue/30',
}
export function Pill({ tone = 'mut', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide', TONE[tone], className)}>{children}</span>
}

export function Btn({ children, onClick, variant = 'ghost', disabled, className, title, type = 'button', ...rest }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'danger' | 'soft'; disabled?: boolean; className?: string; title?: string; type?: 'button' | 'submit'; 'aria-pressed'?: boolean; 'aria-label'?: string }) {
  const v = {
    primary: 'bg-[#2f6bff] hover:bg-[#3f7bff] text-white border-[#4f86ff]/60 shadow-[0_6px_22px_rgba(47,107,255,0.35)]',
    ghost: 'bg-white/[0.03] hover:bg-white/[0.07] text-ink border-line',
    soft: 'bg-cyan/10 hover:bg-cyan/18 text-cyan border-cyan/30',
    danger: 'bg-critical/12 hover:bg-critical/20 text-critical border-critical/30',
  }[variant]
  return (
    <button type={type} title={title} onClick={onClick} disabled={disabled} className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40', v, className)} {...rest}>
      {children}
    </button>
  )
}

export function Panel({ kicker, title, icon, actions, children, onClose, className }: { kicker?: string; title: ReactNode; icon?: ReactNode; actions?: ReactNode; children: ReactNode; onClose?: () => void; className?: string }) {
  return (
    <section className={cx('flex flex-col gap-3', className)}>
      <header className="flex items-start gap-2.5">
        {icon && <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-cyan/25 bg-cyan/10 text-cyan">{icon}</div>}
        <div className="min-w-0 flex-1">
          {kicker && <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-cyan/80">{kicker}</div>}
          <h2 className="text-[16px] font-bold leading-tight">{title}</h2>
        </div>
        {actions}
        {onClose && (
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-mut hover:bg-white/5 hover:text-ink">
            <X size={16} />
          </button>
        )}
      </header>
      {children}
    </section>
  )
}

export function Section({ title, children, aside }: { title: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-[0.1em] text-mut">{title}</h3>
        {aside}
      </div>
      {children}
    </div>
  )
}

export function Stat({ label, value, sub, tone, className }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: Tone; className?: string }) {
  const c = tone ? { safe: 'text-safe', watch: 'text-watch', pressure: 'text-pressure', critical: 'text-critical', cyan: 'text-cyan', violet: 'text-violet', mut: 'text-mut', blue: 'text-[#8fb2ff]' }[tone] : 'text-ink'
  return (
    <div className={cx('rounded-xl border border-line bg-white/[0.025] px-3 py-2', className)}>
      <div className="text-[11px] text-mut">{label}</div>
      <div className={cx('text-[17px] font-extrabold leading-snug', c)}>{value}</div>
      {sub && <div className="text-[11px] text-mut">{sub}</div>}
    </div>
  )
}

export function KV({ k, v, mono }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line py-1.5 text-[12.5px] last:border-0">
      <span className="text-mut">{k}</span>
      <span className={cx('text-end font-semibold', mono && 'font-mono text-[11.5px]')}>{v}</span>
    </div>
  )
}

export function Note({ children, tone }: { children: ReactNode; tone?: 'warn' | 'info' | 'err' | 'ok' }) {
  const c = tone === 'warn' ? 'border-watch/30 bg-watch/8 text-[#f3d79a]' : tone === 'err' ? 'border-critical/30 bg-critical/8 text-[#ffb3b3]' : tone === 'ok' ? 'border-safe/30 bg-safe/8 text-[#9df0d6]' : 'border-line bg-white/[0.025] text-mut'
  return <div className={cx('rounded-lg border px-3 py-2 text-[12px] leading-relaxed', c)}>{children}</div>
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-line bg-black/20 p-0.5">
      {options.map((o) => (
        <button key={o.v} aria-pressed={value === o.v} onClick={() => onChange(o.v)} className={cx('rounded-md px-2.5 py-1 text-[12px] font-semibold transition', value === o.v ? 'bg-[#2f6bff] text-white shadow' : 'text-mut hover:text-ink')}>
          {o.l}
        </button>
      ))}
    </div>
  )
}

export function Bar({ value, max, tone = 'safe' }: { value: number; max: number; tone?: Tone }) {
  const c = { safe: '#35CDA2', watch: '#E8B75A', pressure: '#F08B46', critical: '#EF6969', cyan: '#65DDE6', violet: '#A98BFF', mut: '#5d708d', blue: '#3d7bff' }[tone]
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
      <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, (value / Math.max(1e-9, max)) * 100))}%`, background: c }} />
    </div>
  )
}

export function Table({ head, rows, caption }: { head: ReactNode[]; rows: ReactNode[][]; caption?: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-[12px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="bg-white/[0.04] text-mut">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="px-2.5 py-1.5 text-start font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((c, j) => (
                <td key={j} className="px-2.5 py-1.5 align-top whitespace-nowrap">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export const statusTone = (s: string): Tone => (/OPTIMAL|verified|executed|met|healthy|eligible|approved/i.test(s) ? 'safe' : /PARTIAL|unmet|partial|needs|watch|draft|ready|FEASIBLE/i.test(s) ? 'watch' : /INFEASIBLE|ERROR|invalid|critical|failed|ineligible/i.test(s) ? 'critical' : /TIME|UNKNOWN|disabled|unavailable/i.test(s) ? 'violet' : 'mut')
