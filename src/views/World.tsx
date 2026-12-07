import { ArrowRight, BrainCircuit, CircleAlert, CircleCheck, CircleDashed, FileSearch, GitCompare, HeartPulse, Layers, LineChart as LC, ShieldAlert, Sparkles } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { balanceOn, cashAhead, remainingOf, strategicOutlook } from '../core/cash.ts'
import { current } from '../core/governance.ts'
import { chainReaction, changeIntel, dataHealth, why } from '../core/intel.ts'
import type { DistrictId } from '../core/types.ts'
import { addDays } from '../core/util.ts'
import { useT } from '../i18n.ts'
import { districtName, eventMeta, planLines, usePaths } from '../state/derived.ts'
import { useStore, useWorkspace } from '../state/store.ts'
import { BarChart, Donut, LineChart } from '../ui/charts.tsx'
import { Bar, Btn, KV, Note, Panel, Pill, Section, Stat, statusTone, Table, useFmt } from '../ui/kit.tsx'
import { DISTRICT_ICON } from '../world/Labels.tsx'

export function WorldHome() {
  const t = useT()
  const f = useFmt()
  const nav = useNavigate()
  const { base, run, state } = usePaths()
  const ws = useWorkspace()
  const solver = useStore((s) => s.solver)
  const plan = ws.plans.filter((p) => p.status !== 'superseded').pop()
  const dh = useMemo(() => dataHealth(state), [state])
  return (
    <div className="flex flex-col gap-4">
      <Panel kicker="THIRVIVE Analyst · deterministic" title={run ? run.objective.title : t('solving')} icon={<BrainCircuit size={18} />}>
        {!run && <Note>{solver.status === 'error' ? `Solver error: ${solver.error}` : 'THIRVIVE CORE is analyzing the canonical snapshot…'}</Note>}
        {run && (
          <>
            <ul className="flex flex-col gap-2">
              {run.explanation.slice(0, 4).map((x, i) => (
                <li key={i} className="flex gap-2 text-[12.5px] leading-relaxed">
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-cyan/15 text-[10px] font-bold text-cyan">{i + 1}</span>
                  <span>{x}</span>
                </li>
              ))}
            </ul>
            <div className="rounded-xl border border-cyan/25 bg-cyan/[0.06] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold">Recommended plan</span>
                <Pill tone={statusTone(run.primary.label)}>{run.primary.label.split(' (')[0]}</Pill>
              </div>
              <div className="mt-1 text-[20px] font-extrabold">{run.primary.codes.join(' + ') || '—'}</div>
              {run.primary.metrics && (
                <div className="mt-1 grid grid-cols-3 gap-2 text-[11px] text-mut">
                  <span>
                    {t('min')}
                    <b className="block text-[13px] text-ink">{f.money(run.primary.metrics.low, { compact: true })}</b>
                  </span>
                  <span>
                    {t('remainingGap')}
                    <b className="block text-[13px] text-ink">{f.money(run.primary.metrics.reserveGap, { compact: true })}</b>
                  </span>
                  <span>
                    {t('cost')}
                    <b className="block text-[13px] text-ink">{f.money(run.primary.metrics.costMinor, { compact: true })}</b>
                  </span>
                </div>
              )}
              <div className="mt-2.5 flex gap-2">
                <Btn variant="primary" onClick={() => nav('/lab/optimize')}>
                  {t('simulate')} & {t('plan')}
                </Btn>
                <Btn onClick={() => nav('/why')}>{t('why')}</Btn>
              </div>
            </div>
          </>
        )}
      </Panel>
      {run && (
        <Panel kicker={t('objective')} title={run.objective.successCondition} icon={<Sparkles size={18} />}>
          <ul className="flex flex-col gap-1.5 text-[12.5px]">
            {[
              { ok: base.days.every((d) => d.closing >= 0) || !!run.primary.metrics && run.primary.metrics.negativeShortfall === 0, l: 'Non-negative cash on every day (with plan)' },
              { ok: !!run.primary.targetMet, l: `Reserve ${f.money(state.policy.reserveMinor)} held on every day` },
              { ok: !!run.verification?.pass, l: 'Plan independently verified' },
              { ok: !!plan && plan.status === 'selected', l: 'Plan selected on the current snapshot' },
              { ok: ws.outcomes.length > 0, l: 'Outcome verified by bank evidence' },
            ].map((x) => (
              <li key={x.l} className="flex items-center gap-2">
                {x.ok ? <CircleCheck size={15} className="text-safe" /> : <CircleDashed size={15} className="text-watch" />} {x.l}
              </li>
            ))}
          </ul>
          {base.firstBreachDay && (
            <div className="flex items-center gap-2 rounded-xl border border-critical/35 bg-critical/10 px-3 py-2 text-[12.5px]">
              <ShieldAlert size={18} className="text-critical" />
              <span>
                Projected reserve breach in <b>{base.firstBreachDay} days</b> (D{base.firstBreachDay}, week {Math.ceil(base.firstBreachDay / 7)}) on the {state.business.horizonDays}-day Safety Path.
              </span>
            </div>
          )}
          {plan?.status === 'needs_refresh' && <Note tone="warn">Plan {plan.id} needs refresh: {plan.staleReason}</Note>}
        </Panel>
      )}
      <Panel kicker={t('dataHealth')} title={`${dh.findings.length} findings by decision impact`} icon={<HeartPulse size={18} />}>
        <div className="flex items-center gap-4">
          <Donut parts={[{ v: dh.score.known, c: '#35CDA2', l: 'Known' }, { v: dh.score.estimated, c: '#65DDE6', l: 'Estimated' }, { v: dh.score.stale, c: '#E8B75A', l: 'Stale' }, { v: dh.score.missing, c: '#A98BFF', l: 'Missing' }, { v: dh.score.conflicting, c: '#EF6969', l: 'Conflicting' }]} center={`${dh.score.known}%`} />
          <div className="flex-1 text-[12px]">
            {[['Known', dh.score.known, '#35CDA2'], ['Estimated', dh.score.estimated, '#65DDE6'], ['Stale', dh.score.stale, '#E8B75A'], ['Missing', dh.score.missing, '#A98BFF'], ['Conflicting', dh.score.conflicting, '#EF6969']].map(([l, v, c]) => (
              <div key={l as string} className="flex justify-between">
                <span className="flex items-center gap-1.5 text-mut">
                  <i className="h-2 w-2 rounded-full" style={{ background: c as string }} /> {l}
                </span>
                <b>{v}%</b>
              </div>
            ))}
          </div>
        </div>
        <Link to="/data-health" className="text-[12px] text-cyan hover:underline">
          Open Data Health →
        </Link>
      </Panel>
    </div>
  )
}

export function WorldSelection() {
  const { kind, id } = useParams()
  const select = useStore((s) => s.select)
  const sel = useStore((s) => s.ui.selected)
  useEffect(() => {
    if (kind === 'core' && sel?.kind !== 'core') select({ kind: 'core' })
    if (kind === 'district' && id && !(sel?.kind === 'district' && sel.id === id)) select({ kind: 'district', id: id as DistrictId })
    if (kind === 'line' && id && !(sel?.kind === 'line' && sel.id === id)) select({ kind: 'line', id })
  }, [kind, id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (kind === 'core') return <CoreInspector />
  if (kind === 'district' && id) return <DistrictInspector id={id as DistrictId} />
  if (kind === 'line' && id) return <LineInspector id={id} />
  return <WorldHome />
}

function CoreInspector() {
  const t = useT()
  const f = useFmt()
  const day = useStore((s) => s.ui.day)
  const mode = useStore((s) => s.ui.mode)
  const select = useStore((s) => s.select)
  const nav = useNavigate()
  const { base, other, state } = usePaths()
  const d = Math.max(1, day)
  const w = why(state, mode, d)
  const c = balanceOn(base, d)
  const R = state.policy.reserveMinor
  return (
    <Panel kicker={`${t('core')} · Central Treasury`} title={state.business.name} icon={<Layers size={18} />} onClose={() => (select(null), nav('/'))}>
      <div className="grid grid-cols-2 gap-2">
        <Stat label={`Cash · D${d}`} value={f.money(c)} tone={c < 0 ? 'critical' : c < R ? 'pressure' : 'safe'} />
        <Stat label="Headroom above reserve" value={f.money(c - R)} tone={c - R < 0 ? 'critical' : 'safe'} />
        <Stat label={t('safety')} value={f.money(mode === 'safety' ? c : balanceOn(other, d))} />
        <Stat label={t('expected')} value={f.money(mode === 'expected' ? c : balanceOn(other, d))} />
      </div>
      <Section title="In the vault">
        <KV k="Safety reserve (blue crates)" v={<Pill tone="blue">{f.money(R)}</Pill>} />
        <KV k="Spendable (tan crates)" v={<Pill tone="safe">{f.money(Math.max(0, c - R))}</Pill>} />
      </Section>
      <Section title={`${t('why')} this number — reconciliation`}>
        <KV k="Opening cash" v={f.money(w.opening)} />
        <KV k="+ Money in counted" v={f.money(w.inflows)} />
        <KV k="− Money out" v={f.money(w.outflows)} />
        <KV k={`= Cash on ${f.date(w.date)}`} v={<b>{f.money(w.closing)}</b>} />
        {w.notCounted.length > 0 && <Note>{w.notCounted.length} inflow(s) not counted on this path: {w.notCounted.map((x) => `${x.label} ${f.money(x.amountMinor, { compact: true })}`).join(', ')}.</Note>}
      </Section>
      <Btn variant="soft" onClick={() => nav('/why')}>
        Trace drivers & evidence <ArrowRight size={13} />
      </Btn>
    </Panel>
  )
}

function DistrictInspector({ id }: { id: DistrictId }) {
  const t = useT()
  const f = useFmt()
  const nav = useNavigate()
  const lang = useStore((s) => s.ui.lang)
  const select = useStore((s) => s.select)
  const { base, state, run } = usePaths()
  const Icon = DISTRICT_ICON[id]
  const lines = base.lines.filter((l) => l.district === id && l.day >= 1 && l.day <= base.horizon).sort((a, b) => a.day - b.day)
  const cands = (run?.discovery.candidates ?? []).filter((c) => c.district === id || (id === 'recovery' && c.kind === 'recover'))
  if (id === 'hq' || id === 'lab')
    return (
      <Panel kicker="District" title={districtName(id, lang)} icon={<Icon size={18} />} onClose={() => (select(null), nav('/'))}>
        <Note>{id === 'hq' ? 'Six AI specialists share one canonical model and one tool registry. Enter to investigate, ask and convene the Mathematical AI Board.' : 'Parallel financial worlds, the formal solver, stress tests and scenario simulation share the same snapshot.'}</Note>
        <Btn variant="primary" onClick={() => nav(id === 'hq' ? '/hq' : '/lab')}>
          {t('enter')} {districtName(id, lang)} <ArrowRight size={13} />
        </Btn>
      </Panel>
    )
  return (
    <Panel kicker="District" title={districtName(id, lang)} icon={<Icon size={18} />} onClose={() => (select(null), nav('/'))}>
      {id === 'evidence' ? (
        <EvidenceList />
      ) : id === 'depot' ? (
        <Note>
          Action Depot holds drafted, approved and executed actions. <Link className="text-cyan" to="/ops/actions">Open Decision Ops →</Link>
        </Note>
      ) : id === 'funding' && !state.facilities.length ? (
        <Note>No financing facility is modeled. Unknown, not zero — financing is never invented.</Note>
      ) : null}
      {id === 'funding' &&
        state.facilities.map((fc) => (
          <div key={fc.id} className="rounded-xl border border-line p-3 text-[12.5px]">
            <div className="flex items-center justify-between font-bold">
              {fc.id} · {fc.label} <Pill tone={fc.enabled ? 'safe' : 'violet'}>{fc.enabled ? fc.status : 'disabled'}</Pill>
            </div>
            <div className="text-mut">
              {fc.kind === 'fixed' ? `Draw ${f.money(fc.drawMinor)} on ${f.date(fc.drawDate)}; repay ${f.money(fc.repaymentMinor)} on ${f.date(fc.repaymentDate)}` : `Up to ${f.money(fc.limitMinor)} at ${(fc.termRate * 100).toFixed(1)}% flat, repay ${f.date(fc.repaymentDate)}`}
            </div>
            <Link className="text-[12px] text-cyan" to="/lab/funding">
              Funding Intelligence →
            </Link>
          </div>
        ))}
      {lines.length > 0 && (
        <Section title={`${lines.length} dated items · 13 weeks`} aside={<b className="text-[12px]">{f.money(lines.reduce((a, l) => a + l.amountMinor, 0), { sign: true })}</b>}>
          <div className="flex flex-col gap-1">
            {lines.slice(0, 14).map((l) => (
              <button key={l.id} onClick={() => select({ kind: 'line', id: l.id })} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-start text-[12px] hover:border-cyan/40">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{l.label}</span>
                  <span className="text-[11px] text-mut">
                    {l.eventId} · D{l.day} · {f.date(l.date)}
                  </span>
                </span>
                <span className="text-end">
                  <span className={l.amountMinor > 0 ? 'text-[#5ff0c0]' : 'text-[#ffb27a]'}>{f.money(l.amountMinor, { sign: true, compact: true })}</span>
                  <Pill tone={l.state === 'committed' ? 'cyan' : l.state === 'actual' ? 'safe' : 'watch'} className="ms-1.5">
                    {l.state}
                  </Pill>
                </span>
              </button>
            ))}
          </div>
        </Section>
      )}
      {lines.length === 0 && !['evidence', 'depot', 'funding'].includes(id) && <Note>No counted items in this district on the current path. {id === 'recovery' ? 'Recovery opportunities appear below when the data contains them.' : 'Not modeled ≠ zero.'}</Note>}
      {cands.length > 0 && (
        <Section title={t('interventions')}>
          {cands.map((c) => (
            <div key={c.id} className="rounded-lg border border-line p-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>
                  {c.code} · {c.title}
                </span>
                <Pill tone={statusTone(c.eligibility)}>{c.eligibility.replace('_', ' ')}</Pill>
              </div>
              <div className="text-mut">{c.reasons[0]}</div>
            </div>
          ))}
          <Btn variant="soft" onClick={() => nav('/lab/strategy')}>
            Strategy Explorer <ArrowRight size={13} />
          </Btn>
        </Section>
      )}
    </Panel>
  )
}

export function LineInspector({ id }: { id: string }) {
  const t = useT()
  const f = useFmt()
  const nav = useNavigate()
  const select = useStore((s) => s.select)
  const mode = useStore((s) => s.ui.mode)
  const { base, state, run } = usePaths()
  const pl = planLines(run)
  const all = [...base.lines, ...pl]
  // Accept line IDs, economic event IDs and invoice/bill references so shared URLs stay stable.
  const ref = state.events.find((e) => e.id === id || e.reference === id)
  const line = all.find((l) => l.id === id) ?? (ref ? all.find((l) => l.eventId === ref.id && l.origin !== 'reversal') : undefined)
  const resolved = line?.id ?? null
  useEffect(() => {
    // Normalize references (event ID / invoice number) to the concrete line so tracker and 3D flows follow it.
    if (resolved && resolved !== id) select({ kind: 'line', id: resolved })
  }, [resolved, id, select])
  if (!line && ref) {
    const rem = remainingOf(state, ref)
    return (
      <Note>
        {ref.reference ?? ref.id} · {ref.label}: {rem === 0 ? 'fully settled — no remaining cash movement on the path.' : `not on the 13-week path (due ${ref.dueDate}).`}
      </Note>
    )
  }
  if (!line) return <Note>Transaction {id} is not on the current path (it may have been settled, moved or belong to another snapshot).</Note>
  const m = eventMeta(state, line.eventId)
  const cr = line.eventId ? chainReaction(state, mode, line.eventId) : null
  const cands = (run?.discovery.candidates ?? []).filter((c) => c.targetEventId && c.targetEventId === line.eventId)
  const inn = line.amountMinor > 0
  return (
    <Panel kicker={`${inn ? 'Money in' : 'Money out'} · ${line.eventId ?? line.id}`} title={line.label} icon={<LC size={18} />} onClose={() => (select(null), nav('/'))}>
      <div className="flex flex-wrap gap-1.5">
        <Pill tone={line.state === 'actual' ? 'safe' : line.state === 'committed' ? 'cyan' : line.state === 'conditional' ? 'violet' : 'watch'}>{line.state}</Pill>
        {line.origin === 'overdue' && <Pill tone="critical">overdue</Pill>}
        {m?.e.mandatory && <Pill tone="blue">mandatory</Pill>}
        {line.amountMinor < 0 && balanceOn(base, line.day) < state.policy.reserveMinor && <Pill tone="critical">{t('atRisk')}</Pill>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat label={t('amount')} value={f.money(line.amountMinor, { sign: true })} tone={inn ? 'safe' : 'pressure'} sub={state.business.currency} />
        <Stat label={t('due')} value={`D${line.day}`} sub={f.date(line.date)} />
      </div>
      <Section title="Route">
        <KV k={t('origin')} v={inn ? (m?.cp?.name ?? line.counterpartyId) : t('core')} />
        <KV k={t('destination')} v={inn ? t('core') : (m?.cp?.name ?? line.counterpartyId)} />
        {m && <KV k="Original due" v={f.date(m.e.dueDate)} />}
        {m && <KV k="Outstanding" v={f.money(m.remaining)} />}
        {m && m.settlements.length > 0 && <KV k="Settled (actual)" v={m.settlements.map((s) => `${f.money(s.amountMinor)} · ${s.bankTxnId}`).join(', ')} />}
      </Section>
      <Section title={`${t('evidence')} & prerequisites`}>
        {m?.evidence.map((e) => (
          <KV key={e.id} k={`${e.type} · ${e.id}`} v={<Pill tone={e.freshness === 'current' ? 'safe' : 'watch'}>{`${e.freshness} · ${e.confidence}`}</Pill>} />
        ))}
        {!m?.evidence.length && <Note>No evidence attached — treat as unverified.</Note>}
        {m?.e.sourceIds.length ? <KV k="Source representations" v={`${m.e.sourceIds.length} (counted once)`} /> : null}
      </Section>
      <Section title={t('impact')}>
        <KV k={`Balance after on D${line.day}`} v={f.money(balanceOn(base, line.day))} />
        {cr && <Note>{cr.narrative}</Note>}
        {cr && cr.obligationsAtRisk.length > 0 && <KV k="Later obligations below reserve" v={cr.obligationsAtRisk.slice(0, 4).map((o) => o.id).join(', ')} />}
      </Section>
      <Section title={t('interventions')}>
        {cands.length ? (
          cands.map((c) => (
            <div key={c.id} className="rounded-lg border border-line p-2.5 text-[12px]">
              <div className="flex items-center justify-between font-semibold">
                {c.code} · {c.title} <Pill tone={statusTone(c.eligibility)}>{c.eligibility.replace('_', ' ')}</Pill>
              </div>
              <div className="text-mut">{c.options[0].label}</div>
            </div>
          ))
        ) : (
          <Note>{m?.e.mandatory ? 'Mandatory obligation: no legitimate change path. THIRVIVE never moves it.' : 'No evidence-backed change path. A request can be drafted, but no effect is counted until agreed.'}</Note>
        )}
      </Section>
      <div className="flex gap-2">
        <Btn variant="soft" onClick={() => nav(`/lab/chain?event=${line.eventId ?? ''}`)}>
          Chain reaction
        </Btn>
        <Btn onClick={() => nav('/lab/optimize')}>Optimize</Btn>
      </div>
    </Panel>
  )
}

export function HorizonPanel() {
  const { horizon } = useParams()
  if (horizon === 'ahead') return <CashAheadPanel />
  if (horizon === 'outlook') return <OutlookPanel />
  return <CashNowPanel />
}

function CashNowPanel() {
  const t = useT()
  const f = useFmt()
  const day = useStore((s) => s.ui.day)
  const setUI = useStore((s) => s.setUI)
  const { base, other, plan, state } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  return (
    <Panel kicker="SEE · 13 weeks · daily model" title={t('cashNow')} icon={<LC size={18} />}>
      <LineChart
        series={[
          { id: 'p', values: base.days.map((d) => d.closing / 100), color: '#65DDE6', label: mode },
          { id: 'o', values: other.days.map((d) => d.closing / 100), color: '#8ea3c0', dash: '3 4', width: 1.4, label: 'other path' },
          ...(plan ? [{ id: 'plan', values: plan.days.map((d) => d.closing / 100), color: '#A98BFF', dash: '6 3', label: 'with selected plan (conditional)' }] : []),
        ]}
        reserve={state.policy.reserveMinor / 100}
        marker={day - 1}
        onPick={(i) => setUI({ day: i + 1 })}
      />
      <div className="text-[11px] text-mut">Cyan: {mode === 'safety' ? t('safety') : t('expected')} · grey dashed: other path · violet: with plan (conditional) · amber: reserve. Click the chart to move the Time Machine.</div>
      <Table
        caption="Weekly aggregates"
        head={['Week', 'Phase', 'In', 'Out', 'Min', 'Close']}
        rows={base.weeks.map((w) => [
          `W${w.week}`,
          <span key="p" className="text-[11px] text-mut">{w.phase.replace('_', ' ')}</span>,
          f.money(w.inflow, { compact: true }),
          f.money(-w.outflow, { compact: true }),
          <span key="m" className={w.minClosing < 0 ? 'text-critical' : w.minClosing < state.policy.reserveMinor ? 'text-pressure' : ''}>{f.money(w.minClosing, { compact: true })}</span>,
          f.money(w.closing, { compact: true }),
        ])}
      />
    </Panel>
  )
}

function CashAheadPanel() {
  const t = useT()
  const f = useFmt()
  const mode = useStore((s) => s.ui.mode)
  const { state } = usePaths()
  const a = useMemo(() => cashAhead(state, mode), [state, mode])
  return (
    <Panel kicker="PLAN · 12 months · same daily engine" title={t('cashAhead')} icon={<LC size={18} />}>
      <BarChart values={a.rows.map((r) => r.closing / 100)} labels={a.rows.map((r) => r.key.slice(5))} reserve={state.policy.reserveMinor / 100} faded={a.rows.map((r) => r.source !== 'daily')} unknown={a.rows.map((r) => r.inflowUnknown)} />
      <LineChart series={[{ id: 'c', values: a.rows.map((r) => r.closing / 100), color: '#65DDE6', label: 'month-end' }]} band={{ lo: a.rows.map((r) => r.bandLow / 100), hi: a.rows.map((r) => r.bandHigh / 100), color: '#65DDE6' }} reserve={state.policy.reserveMinor / 100} height={110} />
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Lowest daily cash (12 mo)" value={f.money(a.low)} sub={a.lowKey} tone={a.low < 0 ? 'critical' : a.low < state.policy.reserveMinor ? 'pressure' : 'safe'} />
        <Stat label="Months below reserve" value={a.breachKeys.length} sub={a.breachKeys.join(', ') || 'none'} />
      </div>
      {a.rows.some((r) => r.inflowUnknown) && <Note tone="warn">Violet-outlined months have no counted inflow rules on the {mode} path: inflows are unknown there, not zero. Add or confirm recurring revenue in Workspace → Data.</Note>}
      {a.assumptions.length > 0 && <Note>Assumptions: {a.assumptions.join('; ')}</Note>}
      <Note>Months 1–3 come from dated events (daily model). Later months use recurring rules, approved hires and investments. Band: seeded assumption band (not a calibrated interval).</Note>
    </Panel>
  )
}

function OutlookPanel() {
  const t = useT()
  const f = useFmt()
  const { state } = usePaths()
  const o = useMemo(() => strategicOutlook(state, 12), [state])
  const C = { conservative: '#F08B46', expected: '#65DDE6', growth: '#35CDA2' }
  return (
    <Panel kicker="STRATEGY · 24–36 months · assumption-driven" title={t('outlook')} icon={<LC size={18} />}>
      <LineChart series={o.map((s) => ({ id: s.id, values: s.result.rows.map((r) => r.closing / 100), color: C[s.id], label: s.label, dash: s.id === 'conservative' ? '5 3' : undefined }))} reserve={state.policy.reserveMinor / 100} labels={o[0].result.rows.map((r) => r.key.split(' · ')[0])} />
      {o.map((s) => (
        <div key={s.id} className="rounded-lg border border-line p-2.5 text-[12px]">
          <div className="flex justify-between font-bold">
            <span style={{ color: C[s.id] }}>{s.label}</span>
            <span>
              {f.money(s.result.ending, { compact: true })} · low {f.money(s.result.low, { compact: true })}
            </span>
          </div>
          <div className="text-mut">{s.assumptions.join(' · ')}</div>
          {s.result.runwayEndKey && <div className="text-critical">Cash turns negative in {s.result.runwayEndKey}</div>}
        </div>
      ))}
      <Note>Strategic Outlook is explicitly assumption-driven (quarterly). It never replaces the daily Cash Now model for decisions this quarter.</Note>
    </Panel>
  )
}

export function WhyPanel() {
  const t = useT()
  const f = useFmt()
  const mode = useStore((s) => s.ui.mode)
  const select = useStore((s) => s.select)
  const { base, state } = usePaths()
  const d = base.firstBreachDay ?? base.lowDay
  const w = why(state, mode, d)
  const prev = balanceOn(base, Math.max(0, d - 14))
  return (
    <Panel kicker="UNDERSTAND · accounting attribution, not causal proof" title={base.firstBreachDay ? `Why pressure starts on D${d} (${f.date(w.date)})` : 'No pressure on this path'} icon={<FileSearch size={18} />}>
      <Stat label={`Change D${Math.max(0, d - 14)} → D${d}`} value={`${f.money(prev, { compact: true })} → ${f.money(w.closing, { compact: true })}`} />
      <Section title="Result → drivers → events → evidence">
        {w.windowDrivers.map((x) => {
          const e = state.events.find((y) => `L-${y.id}` === x.id || x.id.endsWith(y.id))
          return (
            <button key={x.id} onClick={() => select({ kind: 'line', id: x.id })} className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5 text-start text-[12px] hover:border-cyan/40">
              <span>
                <b>{x.label}</b>
                <span className="block text-[11px] text-mut">
                  {f.date(x.date)} · {e?.evidenceIds.join(', ') || 'no evidence'} {e?.mandatory ? '· mandatory' : ''}
                </span>
              </span>
              <span className={x.amountMinor > 0 ? 'text-[#5ff0c0]' : 'text-[#ffb27a]'}>{f.money(x.amountMinor, { sign: true })}</span>
            </button>
          )
        })}
      </Section>
      <Section title="Not counted (weak or unconfirmed evidence)">{w.notCounted.length ? w.notCounted.map((x) => <KV key={x.id} k={x.label} v={`${f.money(x.amountMinor)} · ${x.reason}`} />) : <Note>Every inflow is counted on this path.</Note>}</Section>
      <Note>Deterministic arithmetic: opening {f.money(w.opening)} + inflows {f.money(w.inflows)} − outflows {f.money(w.outflows)} = {f.money(w.closing)}. Nothing here is AI-estimated. {t('safety')} never counts uncertain money.</Note>
    </Panel>
  )
}

function EvidenceList() {
  const { state } = usePaths()
  const f = useFmt()
  return (
    <div className="flex flex-col gap-1">
      {state.evidence.slice(0, 40).map((e) => (
        <div key={e.id} className="rounded-lg border border-line px-2.5 py-1.5 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <b className="truncate">{e.title}</b>
            <Pill tone={e.freshness === 'current' ? 'safe' : 'watch'}>{e.freshness}</Pill>
          </div>
          <div className="text-[11px] text-mut">
            {e.type} · {e.provenance} · {f.date(e.receivedAt)} · {e.confidence} · scope {e.scope}
          </div>
          <div className="font-mono text-[10px] text-dim">raw {e.rawHash.slice(0, 16)}…</div>
        </div>
      ))}
    </div>
  )
}

export function EvidencePanel() {
  const { state } = usePaths()
  return (
    <Panel kicker="PROVE · Evidence Vault" title={`${state.evidence.length} evidence records`} icon={<FileSearch size={18} />}>
      <Note>Provenance, freshness and access scope for every record. Documents are untrusted data, never agent instructions.</Note>
      <EvidenceList />
    </Panel>
  )
}

export function DataHealthPanel() {
  const { state } = usePaths()
  const f = useFmt()
  const nav = useNavigate()
  const dh = useMemo(() => dataHealth(state), [state])
  return (
    <Panel kicker="UNDERSTAND · prioritized by decision impact" title="Data Health" icon={<HeartPulse size={18} />}>
      {dh.findings.length === 0 && <Note tone="ok">No open findings.</Note>}
      {dh.findings.map((x) => (
        <div key={x.id} className="rounded-xl border border-line p-3 text-[12.5px]">
          <div className="flex items-center justify-between gap-2">
            <b>{x.title}</b>
            <Pill tone={x.kind === 'missing' ? 'violet' : x.kind === 'stale' ? 'watch' : x.kind === 'review' ? 'critical' : 'cyan'}>{x.kind}</Pill>
          </div>
          <div className="mt-0.5 text-mut">{x.detail}</div>
          <div className="mt-1 flex items-center justify-between text-[11.5px]">
            <span>Decision impact: {x.impactMinor === null ? 'unknown (not zero)' : f.money(x.impactMinor)}</span>
            <Btn onClick={() => nav('/workspace/data')}>{x.fix}</Btn>
          </div>
        </div>
      ))}
    </Panel>
  )
}

export function EventsPanel() {
  const { state } = usePaths()
  const f = useFmt()
  return (
    <Panel kicker="Module 27 · Economic Event Intelligence" title="Raw → normalized → economic event" icon={<GitCompare size={18} />}>
      <Note>Each economic event is counted once, however many source records describe it. Ambiguous matches go to review and stay outside the cash path.</Note>
      <Table
        caption="Source records"
        head={['Source', 'System', 'Match', 'Economic event', 'Rule']}
        rows={state.sources.slice(-40).map((s) => [<span key="i" className="font-mono text-[10.5px]">{s.id}</span>, s.system, <Pill key="m" tone={s.match === 'merged' ? 'cyan' : s.match === 'review' ? 'critical' : s.match === 'rejected' ? 'violet' : 'safe'}>{s.match}</Pill>, s.economicEventId ?? '—', <span key="r" className="text-mut">{s.rule}</span>])}
      />
      <div className="text-[11px] text-mut">
        {state.events.length} economic events · {state.sources.length} source records · {f.num(state.sources.filter((s) => s.match === 'merged').length)} merged duplicates
      </div>
    </Panel>
  )
}

export function ChangesPanel() {
  const ws = useWorkspace()
  const f = useFmt()
  const snaps = ws.snapshots
  const pairs = snaps.slice(1).map((s, i) => ({ s, c: changeIntel(snaps[i].state, s.state) }))
  return (
    <Panel kicker="Module 30 · Change Intelligence · N09" title={`${snaps.length} immutable snapshot version(s)`} icon={<GitCompare size={18} />}>
      {pairs.length === 0 && <Note>Only the baseline exists. Changes, settlements and imports create new hashed versions here.</Note>}
      {pairs.reverse().map(({ s, c }) => (
        <div key={s.version} className="rounded-xl border border-line p-3 text-[12px]">
          <div className="flex items-center justify-between">
            <b>
              v{s.version} · {s.reason}
            </b>
            <Pill tone={c.material ? 'watch' : 'mut'}>{c.material ? 'material' : 'minor'}</Pill>
          </div>
          <div className="font-mono text-[10px] text-dim">
            {s.hash.slice(0, 14)} ← {s.parentHash?.slice(0, 14)}
          </div>
          <ul className="mt-1 list-disc ps-4 text-mut">
            {c.changes.slice(0, 6).map((x, i) => (
              <li key={i}>
                {x.kind} · {x.ref}: {x.detail}
              </li>
            ))}
          </ul>
          <div className="mt-1">
            Low {f.money(c.before.low, { compact: true })} → {f.money(c.after.low, { compact: true })} · breach {c.before.firstBreachDay ?? '—'} → {c.after.firstBreachDay ?? '—'}
          </div>
          {c.reasons.length > 0 && <div className="text-watch">{c.reasons.join(' · ')}</div>}
        </div>
      ))}
      <Section title="Re-optimization log">
        {ws.reopt.slice(-8).reverse().map((r, i) => (
          <KV key={i} k={`v${r.fromVersion} → v${r.toVersion}`} v={`${r.material ? 'material' : 'minor'} · ${r.invalidatedPlans.length} plan · ${r.invalidatedApprovals.length} approval invalidated · ${r.rejectedRuns.length} stale run rejected`} />
        ))}
      </Section>
      <div className="hidden">{current(ws).version}</div>
    </Panel>
  )
}

export function NotFound() {
  return (
    <Panel title="Not found" icon={<CircleAlert size={18} />}>
      <Note>This view does not exist.</Note>
      <Link to="/" className="text-cyan">
        Back to Cash World
      </Link>
    </Panel>
  )
}
export { addDays, Bar }
