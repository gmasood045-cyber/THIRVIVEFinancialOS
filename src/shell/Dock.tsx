import { ArrowRight, Crosshair, History, Pause, Play, RotateCcw } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router'
import { balanceOn } from '../core/cash.ts'
import { addDays } from '../core/util.ts'
import { useT } from '../i18n.ts'
import { districtName, eventMeta, usePaths } from '../state/derived.ts'
import { useStore, useWorkspace } from '../state/store.ts'
import { cx, Pill, useFmt } from '../ui/kit.tsx'
import { FLOW } from '../world/Flows.tsx'

export function Legend() {
  const t = useT()
  const items: [string, string, string][] = [
    ['#35CDA2', t('healthy'), 'dot'],
    ['#E8B75A', t('watch'), 'dot'],
    ['#F08B46', t('pressure'), 'dot'],
    ['#EF6969', t('critical'), 'dot'],
    [FLOW.in, t('incoming'), 'bar'],
    [FLOW.out, t('outgoing'), 'bar'],
    [FLOW.ghost, t('scenarioOnly'), 'dash'],
    ['#8ea3c0', t('uncertain'), 'hollow'],
    [FLOW.risk, t('atRisk'), 'bar'],
  ]
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mut">
      {items.map(([c, l, k]) => (
        <span key={l} className="flex items-center gap-1.5">
          {k === 'dot' && <i className="h-2 w-2 rounded-full" style={{ background: c }} />}
          {k === 'bar' && <i className="h-1 w-4 rounded" style={{ background: c }} />}
          {k === 'dash' && <i className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: c }} />}
          {k === 'hollow' && <i className="h-2.5 w-2.5 rounded-full border border-dashed" style={{ borderColor: c }} />}
          {l}
        </span>
      ))}
    </div>
  )
}

function Tracker() {
  const t = useT()
  const f = useFmt()
  const nav = useNavigate()
  const { base, state, plan } = usePaths()
  const ui = useStore((s) => s.ui)
  const setUI = useStore((s) => s.setUI)
  const id = ui.selected?.kind === 'line' ? ui.selected.id : null
  const line = useMemo(() => [...base.lines, ...(plan?.lines ?? [])].find((l) => l.id === id) ?? base.lines.filter((l) => l.day >= Math.max(1, ui.day)).sort((a, b) => a.day - b.day)[0], [base, plan, id, ui.day])
  if (!line) return <div className="text-[12px] text-mut">No dated events in the horizon.</div>
  const m = eventMeta(state, line.eventId)
  const inn = line.amountMinor > 0
  const left = line.day - Math.max(0, ui.day)
  const steps = inn ? ['Invoiced', line.state === 'committed' || line.state === 'actual' ? 'Committed' : 'Expected', 'Due soon', 'Arriving', 'Settled'] : ['Scheduled', 'Approved', 'Due soon', 'Paying', 'Paid']
  const cur = line.state === 'actual' ? 4 : left > 21 ? 1 : left > 7 ? 2 : left > 0 ? 3 : 4
  const bal = balanceOn(base, line.day)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
      <div className="flex min-w-0 flex-1 items-center">
        {steps.map((s, i) => (
          <div key={s} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
            <div className="flex w-full items-center">
              <div className={cx('h-0.5 flex-1', i === 0 ? 'opacity-0' : i <= cur ? 'bg-cyan' : 'bg-white/10')} />
              <div className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[10px] font-bold', i < cur ? 'border-cyan bg-cyan text-bg' : i === cur ? 'border-cyan bg-cyan/20 text-cyan ring-4 ring-cyan/15' : 'border-white/15 text-mut')}>{i < cur ? '✓' : i + 1}</div>
              <div className={cx('h-0.5 flex-1', i === steps.length - 1 ? 'opacity-0' : i < cur ? 'bg-cyan' : 'bg-white/10')} />
            </div>
            <span className={cx('truncate text-[10px]', i === cur ? 'font-semibold text-ink' : 'text-mut')}>{s}</span>
          </div>
        ))}
      </div>
      <button onClick={() => nav(`/world/line/${encodeURIComponent(line.id)}`)} className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-white/[0.03] px-3 py-1.5 text-start hover:border-cyan/40 lg:w-[360px]">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[12px] font-bold">
            <span className="truncate">{line.eventId ?? line.id}</span>
            <Pill tone={line.state === 'actual' ? 'safe' : line.state === 'committed' ? 'cyan' : line.state === 'conditional' ? 'violet' : 'watch'}>{line.state}</Pill>
          </span>
          <span className="block truncate text-[11px] text-mut">
            {inn ? `${m?.cp?.name ?? line.counterpartyId}` : t('core')} <ArrowRight size={10} className="inline rtl:rotate-180" /> {inn ? t('core') : (m?.cp?.name ?? districtName(line.district, ui.lang))}
          </span>
        </span>
        <span className="text-end">
          <span className={cx('block text-[13px] font-extrabold', inn ? 'text-[#5ff0c0]' : 'text-[#ffb27a]')}>{f.money(line.amountMinor, { sign: true })}</span>
          <span className="block text-[10.5px] text-mut">
            {f.date(line.date)} · {left > 0 ? `${left} ${t('days')}` : left === 0 ? t('today') : 'past'} · bal {f.money(bal, { compact: true })}
          </span>
        </span>
      </button>
      <button onClick={() => setUI({ follow: !ui.follow })} aria-pressed={ui.follow} className={cx('hidden h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold lg:flex', ui.follow ? 'border-cyan/50 bg-cyan/15 text-cyan' : 'border-line text-mut')} title="Follow the selected packet with the camera">
        <Crosshair size={13} /> Follow
      </button>
    </div>
  )
}

function TimeMachine({ compact }: { compact: boolean }) {
  const t = useT()
  const f = useFmt()
  const ui = useStore((s) => s.ui)
  const setUI = useStore((s) => s.setUI)
  const ws = useWorkspace()
  const { base, state, plan } = usePaths()
  const minDay = -state.history.length
  const H = base.horizon
  useEffect(() => {
    if (!ui.playing) return
    const id = setInterval(() => {
      const d = useStore.getState().ui.day
      if (d >= H) setUI({ playing: false })
      else setUI({ day: Math.min(H, d + 1) })
    }, ui.reducedMotion ? 600 : 260)
    return () => clearInterval(id)
  }, [ui.playing, H, setUI, ui.reducedMotion])
  const pct = (d: number) => ((d - minDay) / (H - minDay)) * 100
  const marks = [
    ...(base.firstBreachDay ? [{ d: base.firstBreachDay, c: '#F08B46', l: `Breach D${base.firstBreachDay}` }] : []),
    { d: base.lowDay, c: '#EF6969', l: `Low D${base.lowDay}` },
    ...(plan ? [{ d: plan.lowDay, c: '#A98BFF', l: `Plan low D${plan.lowDay}` }] : []),
    ...state.settlements.map((s) => ({ d: Math.round((Date.parse(s.date) - Date.parse(state.business.asOf)) / 864e5), c: '#fff1c4', l: `Actual ${s.bankTxnId}` })),
  ]
  const weeks = Array.from({ length: Math.floor(H / 7) + 1 }, (_, i) => i * 7)
  const label = ui.day < 0 ? `History · ${f.date(addDays(state.business.asOf, ui.day))}` : ui.day === 0 ? `${t('today')} · ${f.date(state.business.asOf)}` : `D${ui.day} · W${Math.ceil(ui.day / 7)} · ${f.date(addDays(state.business.asOf, ui.day))}`
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <button onClick={() => setUI({ playing: !ui.playing, day: ui.day >= H ? 0 : ui.day })} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#2f6bff] text-white shadow-[0_6px_20px_rgba(47,107,255,0.45)]" aria-label={ui.playing ? t('pause') : t('play')}>
        {ui.playing ? <Pause size={16} /> : <Play size={16} className="ms-0.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold">{t('timeMachine')}</span>
          <span className="flex items-center gap-1.5">
            <span className="rounded-md bg-[#2f6bff] px-1.5 py-0.5 font-bold text-white">{label}</span>
            {ui.replayVersion !== null && <Pill tone="violet">Replay v{ui.replayVersion} · read-only</Pill>}
          </span>
        </div>
        <div className="relative h-7">
          <div className="absolute inset-x-0 top-3 h-1 rounded-full bg-white/10" />
          <div className="absolute top-3 h-1 rounded-full bg-white/25" style={{ insetInlineStart: 0, width: `${pct(0)}%` }} />
          {weeks.map((w) => (
            <span key={w} className="absolute top-[9px] h-2.5 w-px bg-white/20" style={{ insetInlineStart: `${pct(w)}%` }} />
          ))}
          {marks.map((m, i) => (
            <span key={i} title={m.l} className="absolute top-[7px] h-3 w-3 -translate-x-1/2 rounded-full border-2 border-bg rtl:translate-x-1/2" style={{ insetInlineStart: `${pct(m.d)}%`, background: m.c }} />
          ))}
          <input type="range" min={minDay} max={H} value={ui.day} onChange={(e) => setUI({ day: +e.target.value, playing: false })} aria-label="Selected day" className="absolute inset-0 w-full cursor-pointer opacity-0" />
          <span className="pointer-events-none absolute top-1 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white bg-cyan shadow-[0_0_14px_#65DDE6] rtl:translate-x-1/2" style={{ insetInlineStart: `${pct(ui.day)}%` }} />
        </div>
        {!compact && (
          <div className="flex justify-between text-[10px] text-dim">
            <span>{minDay < 0 ? `${-minDay}d history` : 'No historical actuals in this dataset'}</span>
            <span>Now</span>
            <span>W4 operational</span>
            <span>W8 early warning</span>
            <span>W13 preparation</span>
          </div>
        )}
      </div>
      <button onClick={() => setUI({ day: 0, playing: false })} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line text-mut hover:text-ink" aria-label={t('reset')}>
        <RotateCcw size={14} />
      </button>
      {!compact && (
        <select value={ui.replayVersion ?? ''} onChange={(e) => setUI({ replayVersion: e.target.value ? +e.target.value : null })} className="h-8 rounded-lg border border-line bg-bg px-2 text-[11.5px] text-ink" aria-label="Replay snapshot version">
          <option value="">Live v{ws.snapshots.length}</option>
          {ws.snapshots.slice(0, -1).map((s) => (
            <option key={s.version} value={s.version}>
              Replay v{s.version} · {s.changeKind}
            </option>
          ))}
        </select>
      )}
      {!compact && <History size={14} className="text-dim" />}
    </div>
  )
}

export default function Dock({ compact }: { compact: boolean }) {
  const t = useT()
  return (
    <div className="glass flex flex-col gap-2 rounded-2xl px-3 py-2.5">
      <TimeMachine compact={compact} />
      {!compact && (
        <div className="flex flex-col gap-2 border-t border-line pt-2 xl:flex-row xl:items-center">
          <span className="shrink-0 text-[11px] font-bold uppercase tracking-[0.1em] text-mut">{t('track')}</span>
          <Tracker />
        </div>
      )}
      {!compact && <Legend />}
    </div>
  )
}
