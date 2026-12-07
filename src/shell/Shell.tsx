import { Activity, Bot, Boxes, ChevronDown, Compass, Cpu, FlaskConical, Globe2, Home, Languages, Lock, Minus, Plus, RotateCcw, RotateCw, Search, Table2, Target, Volume2, VolumeX, Wallet } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { balanceOn, cashAhead, strategicOutlook } from '../core/cash.ts'
import { current } from '../core/governance.ts'
import { levelOf } from '../core/intel.ts'
import { DICT, useT } from '../i18n.ts'
import { LEVEL_COLOR, usePaths } from '../state/derived.ts'
import { useStore, useWorkspace } from '../state/store.ts'
import { cx, Pill, Seg, useFmt } from '../ui/kit.tsx'
import { camera, HOME } from '../world/camera.ts'
import Dock from './Dock.tsx'
import Fallback from './Fallback.tsx'
import { LabelLayer } from '../world/ScreenLabel.tsx'

const CashWorldCanvas = lazy(() => import('../world/CashWorldCanvas.tsx'))
const LabCanvas = lazy(() => import('../lab/LabCanvas.tsx'))
const HQCanvas = lazy(() => import('../hq/HQCanvas.tsx'))

export function webglAvailable(): boolean {
  if (typeof window === 'undefined') return false
  if (new URLSearchParams(location.search).has('nogl')) return false
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

export function useIsMobile() {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.innerWidth < 900)
  useEffect(() => {
    const f = () => setM(window.innerWidth < 900)
    addEventListener('resize', f)
    return () => removeEventListener('resize', f)
  }, [])
  return m
}

function useSection() {
  const p = useLocation().pathname.split('/')[1]
  if (p === 'lab') return 'lab'
  if (p === 'hq') return 'hq'
  if (p === 'missions' || p === 'ops' || p === 'workspace') return 'page'
  return 'world'
}

const NAV = [
  { to: '/', k: 'cashWorld', icon: Globe2, end: true },
  { to: '/lab', k: 'decisionLab', icon: FlaskConical },
  { to: '/hq', k: 'hq', icon: Bot },
  { to: '/missions', k: 'missions', icon: Target },
  { to: '/ops', k: 'ops', icon: Boxes },
  { to: '/workspace', k: 'workspace', icon: Wallet },
] as const
const LENSES = [
  { to: '/cash/now', k: 'cashNow' },
  { to: '/cash/ahead', k: 'cashAhead' },
  { to: '/cash/outlook', k: 'outlook' },
  { to: '/why', k: 'why' },
  { to: '/evidence', k: 'evidence' },
  { to: '/data-health', k: 'dataHealth' },
] as const

function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#65DDE6" />
          <stop offset="1" stopColor="#3d7bff" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill="#0c1f38" stroke="url(#lg)" strokeWidth="1.5" />
      <path d="M11 13h18M20 13v15" stroke="#EAF5FF" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M9 30c6 0 8-5 12-4s6-3 10-7" fill="none" stroke="url(#lg)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

function Rail() {
  const t = useT()
  return (
    <nav aria-label="Primary" className="glass z-30 hidden w-[208px] shrink-0 flex-col gap-1 rounded-2xl p-3 lg:flex">
      <div className="mb-3 flex items-center gap-2.5 px-1">
        <Logo />
        <div>
          <div className="text-[17px] font-extrabold tracking-tight">{t('brand')}</div>
          <div className="text-[10.5px] text-mut">{t('tagline')}</div>
        </div>
      </div>
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={'end' in n} className={({ isActive }) => cx('flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-semibold transition', isActive ? 'bg-[#2f6bff] text-white shadow-[0_6px_20px_rgba(47,107,255,0.35)]' : 'text-[#c2d3e8] hover:bg-white/5')}>
          <n.icon size={16} />
          {t(n.k)}
        </NavLink>
      ))}
      <div className="mt-4 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-dim">Lenses</div>
      {LENSES.map((n) => (
        <NavLink key={n.to} to={n.to} className={({ isActive }) => cx('rounded-lg px-3 py-1.5 text-[12.5px] transition', isActive ? 'bg-white/8 text-cyan' : 'text-mut hover:bg-white/5 hover:text-ink')}>
          {t(n.k)}
        </NavLink>
      ))}
      <div className="mt-auto rounded-xl border border-line bg-white/[0.02] p-2.5 text-[11px]">
        <div className="flex items-center gap-1.5 font-semibold">
          <Lock size={12} className="text-safe" /> {t('private')}
        </div>
        <div className="mt-0.5 text-mut">{t('privateSub')}</div>
      </div>
    </nav>
  )
}

function WorkspaceSwitch() {
  const { workspaces, order, activeId, setActive } = useStore()
  const [open, setOpen] = useState(false)
  const ws = workspaces[activeId]
  const b = current(ws).state.business
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="listbox" className="flex items-center gap-2 rounded-xl border border-line bg-white/[0.03] px-2.5 py-1.5 text-start hover:bg-white/[0.06]">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#2f6bff] text-[11px] font-extrabold">{b.code}</span>
        <span className="hidden sm:block">
          <span className="block max-w-[180px] truncate text-[13px] font-bold">{b.name}</span>
          <span className="block text-[10.5px] text-mut">{b.fixtureId ? `${b.fixtureId} · synthetic` : 'Synthetic dataset'}</span>
        </span>
        <ChevronDown size={14} className="text-mut" />
      </button>
      {open && (
        <div role="listbox" className="glass absolute top-12 z-50 w-[300px] rounded-xl p-1.5 start-0">
          {order.map((id) => {
            const s = current(workspaces[id]).state
            return (
              <button key={id} role="option" aria-selected={id === activeId} onClick={() => (setActive(id), setOpen(false))} className={cx('flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start hover:bg-white/5', id === activeId && 'bg-white/5')}>
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-white/8 text-[11px] font-extrabold">{s.business.code}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-semibold">{s.business.name}</span>
                  <span className="block text-[10.5px] text-mut">{s.business.sector}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function TopBar() {
  const t = useT()
  const ui = useStore((s) => s.ui)
  const setUI = useStore((s) => s.setUI)
  const solver = useStore((s) => s.solver)
  const ws = useWorkspace()
  const nav = useNavigate()
  const loc = useLocation()
  const mode = ui.replayVersion !== null ? 'replay' : loc.pathname.startsWith('/lab/simulate') ? 'simulate' : 'live'
  const member = ws.members.find((m) => m.id === ui.actor)
  return (
    <header className="glass z-30 flex h-[56px] shrink-0 items-center gap-2 rounded-2xl px-2.5 sm:gap-3 sm:px-3">
      <div className="lg:hidden">
        <Logo size={26} />
      </div>
      <WorkspaceSwitch />
      <div className="hidden md:block">
        <Seg
          label="Time mode"
          value={mode}
          onChange={(v) => {
            if (v === 'live') setUI({ replayVersion: null })
            if (v === 'simulate') nav('/lab/simulate')
            if (v === 'replay') setUI({ replayVersion: Math.max(1, current(ws).version - 1) })
          }}
          options={[
            { v: 'live', l: t('live') },
            { v: 'simulate', l: t('simulate') },
            { v: 'replay', l: t('replay') },
          ]}
        />
      </div>
      <div className="hidden xl:block">
        <Seg label="Forecast path" value={ui.mode} onChange={(v) => setUI({ mode: v })} options={[{ v: 'safety', l: t('safety') }, { v: 'expected', l: t('expected') }]} />
      </div>
      <div className="flex-1" />
      <button onClick={() => nav('/lab/optimize')} className="hidden items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-[11px] text-mut hover:text-ink sm:flex" title="THIRVIVE CORE solver status">
        <Cpu size={13} className={solver.status === 'running' ? 'animate-pulse text-cyan' : solver.status === 'error' ? 'text-critical' : 'text-safe'} />
        {solver.status === 'running' ? t('solving') : solver.status === 'error' ? 'Solver error' : `CORE ${solver.lastMs ?? '–'} ms`}
        {solver.rejected > 0 && <Pill tone="violet">{solver.rejected} stale rejected</Pill>}
      </button>
      <button onClick={() => nav('/hq/ask')} className="hidden h-9 items-center gap-2 rounded-xl border border-line bg-black/20 px-3 text-[12px] text-mut hover:text-ink md:flex" aria-label={t('ask')}>
        <Search size={14} /> {t('askPh')}
      </button>
      <button onClick={() => setUI({ table: !ui.table })} aria-pressed={ui.table} className={cx('grid h-9 w-9 place-items-center rounded-xl border border-line', ui.table ? 'bg-cyan/15 text-cyan' : 'text-mut hover:text-ink')} aria-label={t('table')} title={t('table')}>
        <Table2 size={15} />
      </button>
      <button onClick={() => setUI({ lang: ui.lang === 'en' ? 'ar' : 'en' })} className="flex h-9 items-center gap-1.5 rounded-xl border border-line px-2.5 text-[12px] font-semibold text-mut hover:text-ink" aria-label="Language">
        <Languages size={14} /> <span className="hidden sm:inline">{t('language')}</span>
      </button>
      <button onClick={() => setUI({ sound: ui.sound ? 0 : 1 })} aria-pressed={!!ui.sound} className="hidden h-9 w-9 place-items-center rounded-xl border border-line text-mut hover:text-ink sm:grid" aria-label={ui.sound ? 'Sound on' : 'Sound off'}>
        {ui.sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
      </button>
      <div className="hidden items-center gap-2 ps-1 lg:flex">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-[#3d7bff] to-[#65DDE6] text-[11px] font-extrabold">{member?.name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</span>
        <span className="leading-tight">
          <span className="block text-[12px] font-semibold">{member?.name}</span>
          <span className="block text-[10.5px] capitalize text-mut">{member?.role}</span>
        </span>
      </div>
    </header>
  )
}

function Kpis() {
  const t = useT()
  const f = useFmt()
  const { base, state, plan, run } = usePaths()
  const day = useStore((s) => s.ui.day)
  const nav = useNavigate()
  const ahead = useMemo(() => cashAhead(state, 'expected'), [state])
  const outlook = useMemo(() => strategicOutlook(state, 12), [state])
  const R = state.policy.reserveMinor
  const now = day < 0 ? (state.history[state.history.length + day]?.closingMinor ?? base.opening) : balanceOn(base, day)
  const c30 = balanceOn(base, Math.min(base.horizon, Math.max(1, day) + 30))
  const lvl = levelOf(now, R)
  const breach = base.firstBreachDay
  const exp = outlook.find((o) => o.id === 'expected')!.result
  const unknownOutlook = exp.rows.some((r) => r.inflowUnknown)
  const cards = [
    { k: 'cashNow', v: f.money(now), sub: <Pill tone={lvl === 'healthy' ? 'safe' : lvl === 'watch' ? 'watch' : lvl === 'pressure' ? 'pressure' : 'critical'}>{t(lvl)}</Pill>, to: '/cash/now', icon: Activity },
    { k: 'cashAhead', v: f.money(c30), sub: <span className="text-mut">{t('days')} +30 · {f.money(c30 - now, { sign: true, compact: true })}</span>, to: '/cash/now', icon: Compass, label: `${t('cashAhead')} (30d)` },
    { k: 'nextPressure', v: breach ? `${Math.max(0, breach - Math.max(0, day))} ${t('days')}` : '—', sub: <span className="text-mut">{breach ? `${t('untilBreach')} · D${breach}` : t('noBreach')}</span>, to: '/why', icon: Target, tone: breach ? '#F08B46' : undefined },
    { k: 'projectedLow', v: f.money(base.low), sub: <span className="text-mut">D{base.lowDay}{plan ? ` · plan ${f.money(plan.low, { compact: true })}` : ''}</span>, to: '/lab/optimize', icon: Home, tone: LEVEL_COLOR[levelOf(base.low, R)] },
    { k: 'outlook', v: f.money(exp.ending, { compact: true }), sub: <span className="text-mut">{unknownOutlook ? 'Assumption-limited · ' : ''}36 mo · {ahead.breachKeys.length} weak months</span>, to: '/cash/outlook', icon: Globe2 },
  ] as const
  return (
    <div className="pointer-events-auto flex gap-2 overflow-x-auto pb-1" role="region" aria-label="Key figures">
      {cards.map((c) => (
        <button key={c.k} onClick={() => nav(c.to)} className="glass flex min-w-[178px] shrink-0 items-center gap-2.5 rounded-2xl px-3 py-2.5 text-start hover:border-cyan/40">
          <span className="grid h-9 w-9 place-items-center rounded-xl border border-cyan/25 bg-cyan/10 text-cyan">
            <c.icon size={16} />
          </span>
          <span className="min-w-0">
            <span className="block text-[11.5px] text-mut">{'label' in c ? c.label : t(c.k)}</span>
            <span className="block text-[18px] font-extrabold leading-tight" style={{ color: 'tone' in c ? c.tone : undefined }}>
              {c.v}
            </span>
            <span className="block text-[10.5px]">{c.sub}</span>
          </span>
        </button>
      ))}
      {run && (
        <button onClick={() => nav('/lab/optimize')} className="glass flex min-w-[220px] shrink-0 flex-col justify-center rounded-2xl px-3 py-2 text-start hover:border-cyan/40">
          <span className="text-[11px] text-mut">{t('objective')}</span>
          <span className="text-[12.5px] font-bold leading-snug">{run.objective.title}</span>
          <span className="mt-0.5 text-[10.5px]">
            <Pill tone={run.primary.targetMet ? 'safe' : 'watch'}>{run.primary.label.split(' (')[0]}</Pill>
          </span>
        </button>
      )}
    </div>
  )
}

function ZoomControls() {
  const c = () => camera.controls
  const reduced = useStore((s) => s.ui.reducedMotion)
  const select = useStore((s) => s.select)
  const btn = 'grid h-9 w-9 place-items-center text-mut hover:bg-white/5 hover:text-ink'
  return (
    <div className="glass pointer-events-auto flex flex-col overflow-hidden rounded-xl" role="toolbar" aria-label="Camera">
      <button className={btn} aria-label="Zoom in" onClick={() => c()?.dolly(40, !reduced)}>
        <Plus size={15} />
      </button>
      <button className={btn} aria-label="Zoom out" onClick={() => c()?.dolly(-40, !reduced)}>
        <Minus size={15} />
      </button>
      <button className={btn} aria-label="Rotate left" onClick={() => c()?.rotate(-Math.PI / 6, 0, !reduced)}>
        <RotateCcw size={15} />
      </button>
      <button className={btn} aria-label="Rotate right" onClick={() => c()?.rotate(Math.PI / 6, 0, !reduced)}>
        <RotateCw size={15} />
      </button>
      <button className={btn} aria-label="Reset view" onClick={() => (select(null), c()?.setLookAt(...HOME.pos, ...HOME.target, !reduced))}>
        <Home size={15} />
      </button>
    </div>
  )
}

function MobileNav() {
  const t = useT()
  return (
    <nav aria-label="Primary" className="glass z-40 flex shrink-0 justify-around rounded-2xl px-1 py-1 lg:hidden">
      {NAV.slice(0, 5).map((n) => (
        <NavLink key={n.to} to={n.to} end={'end' in n} className={({ isActive }) => cx('flex min-w-[58px] flex-col items-center gap-0.5 rounded-xl px-1.5 py-1.5 text-[10px] font-semibold', isActive ? 'text-cyan' : 'text-mut')}>
          <n.icon size={18} />
          <span className="max-w-[70px] truncate">{t(n.k)}</span>
        </NavLink>
      ))}
    </nav>
  )
}

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed bottom-24 start-1/2 z-[60] flex -translate-x-1/2 flex-col gap-2 rtl:translate-x-1/2" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={cx('glass max-w-[560px] rounded-xl px-3.5 py-2 text-[12.5px]', x.tone === 'warn' && 'border-watch/40', x.tone === 'err' && 'border-critical/40', x.tone === 'ok' && 'border-safe/40')}>
          {x.text}
        </div>
      ))}
    </div>
  )
}

function SelectionSync() {
  const sel = useStore((s) => s.ui.selected)
  const nav = useNavigate()
  const loc = useLocation()
  useEffect(() => {
    if (!sel) return
    const to = sel.kind === 'core' ? '/world/core' : sel.kind === 'district' ? `/world/district/${sel.id}` : `/world/line/${encodeURIComponent(sel.id)}`
    if (sel.kind === 'district' && (sel.id === 'hq' || sel.id === 'lab')) return
    if (loc.pathname !== to && (loc.pathname === '/' || loc.pathname.startsWith('/world') || loc.pathname.startsWith('/cash') || ['/why', '/evidence', '/data-health', '/events', '/changes'].includes(loc.pathname))) nav(to)
  }, [sel]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

export default function Shell() {
  const section = useSection()
  const lang = useStore((s) => s.ui.lang)
  const table = useStore((s) => s.ui.table)
  const requestRun = useStore((s) => s.requestRun)
  const activeHash = useStore((s) => current(s.workspaces[s.activeId]).hash)
  const [gl] = useState(webglAvailable)
  const mobile = useIsMobile()
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.title = `${DICT[lang].brand} · ${DICT[lang].cashWorld}`
  }, [lang])
  useEffect(() => {
    requestRun()
  }, [activeHash, requestRun])
  const stage = !gl ? null : section === 'lab' ? <LabCanvas /> : section === 'hq' ? <HQCanvas /> : <CashWorldCanvas hideLabels={section === 'page' || (mobile && section === 'world')} />
  return (
    <div className="fixed inset-0 overflow-hidden bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[70] focus:m-2 focus:rounded-lg focus:bg-cyan focus:px-3 focus:py-2 focus:text-bg">
        Skip to content
      </a>
      <div className="absolute inset-0 isolate" aria-hidden={section === 'page'}>
        <Suspense fallback={<div className="grid h-full place-items-center text-mut">Loading 3D world…</div>}>{stage}</Suspense>
        {gl && section !== 'page' && <LabelLayer />}
        {!gl && <Fallback />}
        {section === 'page' && <div className="absolute inset-0 bg-bg/80 backdrop-blur-[2px]" />}
      </div>
      <SelectionSync />
      <div className="pointer-events-none relative z-10 flex h-full gap-3 p-2.5 sm:p-3">
        <div className="pointer-events-auto hidden lg:flex">
          <Rail />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="pointer-events-auto">
            <TopBar />
          </div>
          {section !== 'page' && <Kpis />}
          <main id="main" className="relative flex min-h-0 flex-1 gap-3">
            {section === 'page' ? (
              <div className="glass pointer-events-auto min-h-0 flex-1 overflow-y-auto rounded-2xl p-4 sm:p-5">
                <Outlet />
              </div>
            ) : (
              <>
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div className="flex justify-end">{section === 'world' && gl && !mobile && <ZoomControls />}</div>
                  {table && section === 'world' && <TableOverlay />}
                </div>
                <aside aria-label="Inspector" className={cx('glass pointer-events-auto flex min-h-0 flex-col overflow-y-auto rounded-2xl p-4', mobile ? 'absolute inset-x-0 bottom-0 max-h-[46vh]' : 'w-[384px] shrink-0')}>
                  <Outlet />
                </aside>
              </>
            )}
          </main>
          {section !== 'page' && (
            <div className="pointer-events-auto">
              <Dock compact={mobile} />
            </div>
          )}
          <div className="pointer-events-auto">
            <MobileNav />
          </div>
        </div>
      </div>
      <Toasts />
    </div>
  )
}

import TableOverlay from './TableOverlay.tsx'
