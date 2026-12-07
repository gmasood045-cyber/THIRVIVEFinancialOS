import { Cpu, FlaskConical, GitBranch, Layers3, Network, Scale, ShieldCheck, Sigma, Waves } from 'lucide-react'
import { useMemo, useState } from 'react'
import { NavLink, useNavigate, useParams, useSearchParams } from 'react-router'
import { balanceOn, cashNow } from '../core/cash.ts'
import { current, scenarioState, type ScenarioAssumptions } from '../core/governance.ts'
import { chainReaction, decisionGraph } from '../core/intel.ts'
import type { CoreRun } from '../core/runner.ts'
import type { SolverStatus } from '../core/solver/milp.ts'
import { evaluatePlan } from '../core/solver/verify.ts'
import { useT } from '../i18n.ts'
import { planLines, usePaths } from '../state/derived.ts'
import * as ops from '../state/ops.ts'
import { solveInWorker } from '../state/solverClient.ts'
import { useStore, useWorkspace } from '../state/store.ts'
import { LineChart } from '../ui/charts.tsx'
import { Btn, cx, KV, Note, Panel, Pill, Section, Stat, statusTone, Table, useFmt } from '../ui/kit.tsx'

const TABS = [
  ['optimize', 'CORE'],
  ['worlds', 'Worlds'],
  ['strategy', 'Strategy'],
  ['funding', 'Funding'],
  ['simulate', 'Simulate'],
  ['compare', 'Compare'],
  ['stress', 'Stress'],
  ['chain', 'Chain'],
  ['plan', 'Plan'],
] as const

function LabNav() {
  return (
    <nav aria-label="Decision Lab" className="-mx-1 mb-3 flex flex-wrap gap-1">
      {TABS.map(([k, l]) => (
        <NavLink key={k} to={`/lab/${k}`} className={({ isActive }) => cx('rounded-lg px-2 py-1 text-[11.5px] font-semibold', isActive ? 'bg-[#2f6bff] text-white' : 'text-mut hover:bg-white/5 hover:text-ink')}>
          {l}
        </NavLink>
      ))}
    </nav>
  )
}

export function LabRoute() {
  const { panel = 'optimize' } = useParams()
  const P = { optimize: Optimize, worlds: Worlds, strategy: Strategy, recovery: Strategy, protection: Strategy, funding: Funding, simulate: Simulate, compare: Compare, stress: Stress, chain: Chain, plan: PlanPanel }[panel] ?? Optimize
  return (
    <div>
      <LabNav />
      <P />
    </div>
  )
}

function NeedRun({ children }: { children: (r: CoreRun) => React.ReactNode }) {
  const { run } = usePaths()
  const solver = useStore((s) => s.solver)
  if (!run) return <Note>{solver.status === 'error' ? `Solver error: ${solver.error}` : 'THIRVIVE CORE is solving the current snapshot…'}</Note>
  return <>{children(run)}</>
}

function StatusBadge({ s }: { s: SolverStatus | string }) {
  return <Pill tone={statusTone(s)}>{s}</Pill>
}

function Optimize() {
  const f = useFmt()
  const nav = useNavigate()
  const requestRun = useStore((s) => s.requestRun)
  const snap = usePaths().snap
  const [inj, setInj] = useState<CoreRun | null>(null)
  return (
    <NeedRun>
      {(r) => (
        <Panel kicker="THIRVIVE CORE · N01–N05 · formal MILP" title={r.primary.label} icon={<Cpu size={18} />} actions={<Btn onClick={() => requestRun(true)}>Re-run</Btn>}>
          {r.primary.metrics && (
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Min cash" value={f.money(r.primary.metrics.low, { compact: true })} sub={`D${r.primary.metrics.lowDay}`} tone={r.primary.metrics.low < 0 ? 'critical' : r.primary.metrics.reserveGap > 0 ? 'pressure' : 'safe'} />
              <Stat label="Reserve gap" value={f.money(r.primary.metrics.reserveGap, { compact: true })} tone={r.primary.metrics.reserveGap > 0 ? 'watch' : 'safe'} />
              <Stat label="Econ. cost" value={f.money(r.primary.metrics.costMinor, { compact: true })} />
            </div>
          )}
          {r.primary.partial && <Note tone="warn">Strict reserve target is infeasible. This is the best diagnostic partial plan — the mission is NOT successful.</Note>}
          <Section title="N01 · Business state">
            <div className="grid grid-cols-2 gap-x-3">
              {r.detection.metrics.slice(0, 6).map((m) => (
                <KV key={m.label} k={m.label} v={m.value} />
              ))}
            </div>
            <KV k="Classification" v={<Pill tone={r.detection.level === 'healthy' ? 'safe' : r.detection.level === 'watch' ? 'watch' : r.detection.level === 'pressure' ? 'pressure' : 'critical'}>{`${r.detection.level}${r.detection.phase ? ' · ' + r.detection.phase.replace('_', ' ') : ''}`}</Pill>} />
          </Section>
          <Section title="N02 · Adaptive objective (no configuration studio)">
            <div className="text-[13px] font-bold">{r.objective.title}</div>
            <ul className="list-disc ps-4 text-[12px] text-mut">
              {r.objective.rationale.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <div className="text-[11.5px] text-mut">Lexicographic order: {r.objective.lexOrder.join(' → ')}</div>
            {r.objective.questions.map((q) => (
              <Note key={q.id} tone="warn">
                <b>Clarification needed:</b> {q.question} <span className="text-mut">({q.why})</span>
              </Note>
            ))}
          </Section>
          <Section title="N03 · Constraint library">
            <div className="flex flex-wrap gap-1">
              {r.constraints.filter((c) => c.active).map((c) => (
                <span key={c.id} title={`${c.formula} · ${c.source}`} className="rounded-md border border-line bg-white/[0.03] px-1.5 py-0.5 text-[10.5px]">
                  <b className={c.type === 'hard' ? 'text-critical' : c.type === 'target' ? 'text-watch' : 'text-cyan'}>{c.type}</b> {c.label}
                </span>
              ))}
            </div>
          </Section>
          <Section title={`N04 · ${r.discovery.candidates.length} interventions discovered from data`}>
            {r.discovery.candidates.map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-[12px]">
                <span className="min-w-0">
                  <b>
                    {c.code} · {c.title}
                  </b>
                  <span className="block text-[11px] text-mut">
                    {c.options[0]?.label} · cost {f.money(c.options[0]?.costMinor ?? 0)}
                  </span>
                  <span className="block text-[11px] text-dim">{c.reasons.join(' ')}</span>
                </span>
                <Pill tone={statusTone(c.eligibility)}>{c.eligibility.replace('_', ' ')}</Pill>
              </div>
            ))}
            {r.discovery.exclusions.slice(0, 4).map((x) => (
              <div key={x.ref} className="text-[11px] text-dim">
                ✕ {x.label}: {x.reason}
              </div>
            ))}
          </Section>
          <Section title={`N05 · ${r.engine.name} ${r.engine.version}`} aside={<span className="text-[11px] text-mut">{r.problemSummary.vars} vars · {r.problemSummary.rows} dated rows · D1–D{r.problemSummary.horizonDays}</span>}>
            <Table
              caption="Solver stages"
              head={['Model', 'Stage', 'Status', 'Objective', 'Gap', 'Bound', 'ms']}
              rows={[...r.strict.stages.map((s) => ['strict', s]), ...(r.diagnostic?.stages ?? []).map((s) => ['diagnostic', s])].map(([m, s]) => {
                const st = s as CoreRun['strict']['stages'][number]
                return [m as string, st.name, <StatusBadge key="s" s={st.status} />, st.objective === null ? '—' : f.num(Math.round(st.objective * 100) / 100), st.mipGap === null ? '—' : st.mipGap.toFixed(4), st.dualBound === null || !Number.isFinite(st.dualBound) ? '—' : f.num(Math.round(st.dualBound * 100) / 100), st.ms.toFixed(1)]
              })}
            />
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span>Strict:</span> <StatusBadge s={r.strict.status} /> <span>Diagnostic:</span> <StatusBadge s={r.diagnostic?.status ?? 'not run'} /> <span>targetMet:</span> <Pill tone={r.primary.targetMet ? 'safe' : 'watch'}>{String(r.primary.targetMet)}</Pill>
            </div>
            <Note>{(r.diagnostic ?? r.strict).proof}</Note>
            {r.strict.status === 'INFEASIBLE' && <Note>{r.strict.proof}</Note>}
            <details className="rounded-lg border border-line p-2 text-[11px]">
              <summary className="cursor-pointer font-semibold">LP model (CPLEX LP format, last stage)</summary>
              <pre className="mt-2 max-h-64 overflow-auto font-mono text-[10px] text-mut">{(r.diagnostic ?? r.strict).lp}</pre>
            </details>
          </Section>
          <Section title="Independent verification">
            {r.verification ? r.verification.checks.map((c) => <KV key={c.id} k={c.label} v={<span className={c.pass ? 'text-safe' : 'text-critical'}>{c.pass ? '✓' : '✕'} {c.detail}</span>} />) : <Note>No plan to verify.</Note>}
            <KV k="Exhaustive oracle" v={r.oracle.applicable ? <Pill tone={r.oracleAgrees ? 'safe' : 'critical'}>{r.oracleAgrees ? `agrees · ${r.oracle.combinations} combinations` : 'DISAGREES'}</Pill> : <span className="text-mut">{r.oracle.reason}</span>} />
            <KV k="Beam benchmark (heuristic)" v={`${r.beam.best?.codes.join('+') || '—'} · ${r.beamMatchesMilp === null ? 'n/a' : r.beamMatchesMilp ? 'matches MILP' : 'differs from MILP'} · ${r.beam.evaluated} evals`} />
            {r.oracle.applicable && r.oracle.rows.length <= 64 && (
              <Table caption="Oracle combinations" head={['Set', 'Min', 'Gap', 'Cost', 'End', 'Reserve']} rows={r.oracle.rows.map((o) => [o.codes.join('+') || 'none', f.money(o.eval.low, { compact: true }), f.money(o.eval.reserveGap, { compact: true }), f.money(o.eval.costMinor), f.money(o.eval.ending, { compact: true }), o.reserveFeasible ? '✓' : '✕'])} />
            )}
          </Section>
          <div className="text-[11px] text-mut">
            Run {r.runId} · snapshot v{r.snapshotVersion} {r.snapshotHash.slice(0, 10)} · total {r.timings.totalMs.toFixed(0)} ms (MILP {r.timings.milpMs.toFixed(0)}, oracle {r.timings.oracleMs.toFixed(0)}, beam {r.timings.beamMs.toFixed(0)}, alternatives {r.timings.altMs.toFixed(0)})
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn variant="primary" onClick={() => (ops.selectPlan(), nav('/ops/actions'))} disabled={!r.primary.codes.length}>
              Select plan & draft actions
            </Btn>
            <Btn onClick={() => nav('/lab/worlds')}>Parallel worlds</Btn>
            <Btn onClick={() => solveInWorker(snap.state, { inject: { status: 'TIME_LIMIT', raw: 'Time limit reached' }, skipExtras: true }).then(setInj)}>Test: inject TIME_LIMIT</Btn>
          </div>
          {inj && <Note tone="warn">Injected test run → strict {inj.strict.status}, primary “{inj.primary.label}”, selection {inj.primary.codes.length ? inj.primary.codes.join('+') : 'none'}. No optimality or infeasibility is claimed. (Not stored as a plan.)</Note>}
        </Panel>
      )}
    </NeedRun>
  )
}

function Worlds() {
  const f = useFmt()
  const labAlt = useStore((s) => s.ui.labAlt)
  const setUI = useStore((s) => s.setUI)
  return (
    <NeedRun>
      {(r) => (
        <Panel kicker="N07 · autonomous counterfactual worlds" title="Parallel Financial Worlds" icon={<Layers3 size={18} />}>
          <Note>All worlds use snapshot v{r.snapshotVersion}, the same date (Time Machine) and the same camera. Hypothetical worlds never mutate actual records.</Note>
          {r.alternatives.map((a) => (
            <div key={a.id} className={cx('rounded-xl border p-3 text-[12px]', labAlt === a.id ? 'border-cyan/50 bg-cyan/[0.05]' : 'border-line')}>
              <div className="flex items-center justify-between gap-2">
                <b>{a.label}</b>
                <Pill tone={a.targetMet ? 'safe' : a.kind === 'baseline' ? 'critical' : 'watch'}>{a.targetMet ? 'target met' : 'target unmet'}</Pill>
              </div>
              <div className="text-[18px] font-extrabold">{a.codes.join(' + ') || 'no action'}</div>
              <div className="grid grid-cols-4 gap-2 text-[11px] text-mut">
                <span>
                  min<b className="block text-ink">{f.money(a.metrics.low, { compact: true })}</b>
                </span>
                <span>
                  breach<b className="block text-ink">{a.metrics.firstBreachDay ? `D${a.metrics.firstBreachDay}` : '—'}</b>
                </span>
                <span>
                  cost<b className="block text-ink">{f.money(a.metrics.costMinor, { compact: true })}</b>
                </span>
                <span>
                  end<b className="block text-ink">{f.money(a.metrics.ending, { compact: true })}</b>
                </span>
              </div>
              <div className="mt-1 text-[11px] text-dim">{a.note}</div>
              <div className="mt-2 flex gap-2">
                {!['baseline', 'primary'].includes(a.id) && (
                  <Btn onClick={() => setUI({ labAlt: a.id })} aria-pressed={labAlt === a.id}>
                    Show as third world
                  </Btn>
                )}
                {a.kind !== 'baseline' && a.kind !== 'stress' && (
                  <Btn variant="soft" onClick={() => ops.selectPlan(a)}>
                    Select
                  </Btn>
                )}
              </div>
            </div>
          ))}
        </Panel>
      )}
    </NeedRun>
  )
}

function Strategy() {
  const f = useFmt()
  const cols: [string, (k: string) => boolean][] = [
    ['Recover', (k) => k === 'recover'],
    ['Protect', (k) => k === 'protect'],
    ['Adjust / Reduce', (k) => k === 'adjust' || k === 'reduce'],
    ['Fund', (k) => k === 'fund'],
    ['Grow', (k) => k === 'hire' || k === 'invest'],
  ]
  return (
    <NeedRun>
      {(r) => (
        <Panel kicker="Modules 9–12 · Strategy Explorer" title="Recover · Protect · Adjust · Fund · Accept" icon={<GitBranch size={18} />}>
          {cols.map(([title, fn]) => {
            const cs = r.discovery.candidates.filter((c) => fn(c.kind))
            if (!cs.length) return null
            return (
              <Section key={title} title={title}>
                {cs.map((c) => (
                  <div key={c.id} className="rounded-lg border border-line p-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <b>
                        {c.code} · {c.title}
                      </b>
                      <Pill tone={statusTone(c.eligibility)}>{c.eligibility.replace('_', ' ')}</Pill>
                    </div>
                    <div className="text-[11px] text-mut">{c.detail}</div>
                    <div className="text-[11px]">
                      {c.options.length} option(s) · cost {f.money(c.options[0]?.costMinor ?? 0)} · prerequisite: {c.prerequisites.join('; ')}
                    </div>
                    <div className="text-[11px] text-dim">{c.reasons.join(' ')}</div>
                    {c.source.type === 'event' && (c.eligibility === 'eligible' || c.eligibility === 'unavailable') && (
                      <Btn className="mt-1.5" onClick={() => ops.setAvailability(c.code, c.eligibility !== 'eligible')}>
                        {c.eligibility === 'eligible' ? 'Mark unavailable (counterparty declined)' : 'Mark available again'}
                      </Btn>
                    )}
                  </div>
                ))}
              </Section>
            )
          })}
          <Section title="Accept / excluded (never assumed)">
            {r.discovery.exclusions.map((x) => (
              <KV key={x.ref} k={x.label} v={<span className="text-[11px] text-mut">{x.reason}</span>} />
            ))}
          </Section>
        </Panel>
      )}
    </NeedRun>
  )
}

function Funding() {
  const f = useFmt()
  const { state } = usePaths()
  return (
    <NeedRun>
      {(r) => (
        <Panel kicker="Module 16 · Funding Intelligence" title="Financing is not revenue" icon={<Scale size={18} />}>
          {state.facilities.length === 0 && <Note>No facility modeled. THIRVIVE never invents financing availability.</Note>}
          {state.facilities.map((x) => (
            <div key={x.id} className="rounded-xl border border-line p-3 text-[12px]">
              <div className="flex items-center justify-between">
                <b>
                  {x.id} · {x.label}
                </b>
                <span className="flex gap-1">
                  <Pill tone={x.verified ? 'safe' : 'watch'}>{x.verified ? 'verified' : 'unverified'}</Pill>
                  <Pill tone={['committed', 'received'].includes(x.status) ? 'cyan' : 'violet'}>{x.status}</Pill>
                </span>
              </div>
              <div className="mt-1 text-mut">{x.kind === 'fixed' ? `Draw ${f.money(x.drawMinor)} on ${f.date(x.drawDate)} · repay ${f.money(x.repaymentMinor)} on ${f.date(x.repaymentDate)} · cost ${f.money(x.repaymentMinor - x.drawMinor + x.feeMinor)}` : `Revolving up to ${f.money(x.limitMinor)} from ${f.date(x.drawDate)} · ${(x.termRate * 100).toFixed(1)}% flat · fee ${f.money(x.feeMinor)} · repay by ${f.date(x.repaymentDate)}`}</div>
              <div className="text-[11px] text-dim">{x.requires}</div>
              <div className="mt-2 flex items-center gap-2">
                <Btn variant={x.enabled ? 'danger' : 'soft'} onClick={() => ops.toggleFacility(x.id)}>
                  {x.enabled ? 'Disable' : 'Enable as conditional scenario'}
                </Btn>
                <span className="text-[11px] text-mut">{x.enabled ? 'Enabled: the solver may use it; a new snapshot was recorded.' : 'Disabled by default.'}</span>
              </div>
            </div>
          ))}
          {r.alternatives.filter((a) => a.kind === 'with_financing').map((a) => (
            <Note key={a.id}>
              With {a.requiresEnabling?.join(', ')} enabled: {a.codes.join(' + ')} → min {f.money(a.metrics.low)}, gap {f.money(a.metrics.reserveGap)}, cost {f.money(a.metrics.costMinor)}, ending {f.money(a.metrics.ending)} ({a.status}). Repayment and cost included; no actual cash mutation.
            </Note>
          ))}
        </Panel>
      )}
    </NeedRun>
  )
}

function Simulate() {
  const f = useFmt()
  const { base, state } = usePaths()
  const ws = useWorkspace()
  const mode = useStore((s) => s.ui.mode)
  const squad = useStore((s) => s.ui.squad)
  const [a, setA] = useState<ScenarioAssumptions>({ inflowPct: 0, costPct: 0, delayInflowDays: 0 })
  const [name, setName] = useState('My what-if')
  const sc = useMemo(() => cashNow(scenarioState(state, a), mode), [state, a, mode])
  const slider = (k: keyof ScenarioAssumptions, l: string, min: number, max: number, step: number, unit: string) => (
    <label className="flex flex-col gap-1 text-[12px]">
      <span className="flex justify-between">
        {l}
        <b>
          {String(a[k] ?? 0)}
          {unit}
        </b>
      </span>
      <input type="range" min={min} max={max} step={step} value={Number(a[k] ?? 0)} onChange={(e) => setA({ ...a, [k]: +e.target.value })} className="accent-cyan" />
    </label>
  )
  return (
    <Panel kicker="Module 13 · private hypothetical branch" title="Scenario Simulator" icon={<FlaskConical size={18} />}>
      {slider('inflowPct', 'Sales / receipts change', -50, 30, 5, '%')}
      {slider('costPct', 'Cost change', -20, 30, 5, '%')}
      {slider('delayInflowDays', 'Customers pay later by', 0, 45, 1, ' d')}
      <label className="flex flex-col gap-1 text-[12px]">
        Hire (monthly cost, EGP)
        <input type="number" min={0} step={5000} className="rounded-lg border border-line bg-bg px-2 py-1" value={(a.hire?.monthlyMinor ?? 0) / 100} onChange={(e) => setA({ ...a, hire: +e.target.value ? { monthlyMinor: +e.target.value * 100, start: base.days[29]?.date ?? state.business.asOf } : undefined })} />
      </label>
      <LineChart series={[{ id: 'b', values: base.days.map((d) => d.closing / 100), color: '#65DDE6', label: 'baseline' }, { id: 's', values: sc.days.map((d) => d.closing / 100), color: '#A98BFF', dash: '6 3', label: 'scenario' }]} reserve={state.policy.reserveMinor / 100} />
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Low" value={`${f.money(base.low, { compact: true })} → ${f.money(sc.low, { compact: true })}`} tone={sc.low < 0 ? 'critical' : 'cyan'} />
        <Stat label="First breach" value={`${base.firstBreachDay ? 'D' + base.firstBreachDay : '—'} → ${sc.firstBreachDay ? 'D' + sc.firstBreachDay : '—'}`} />
      </div>
      <div className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} className="flex-1 rounded-lg border border-line bg-bg px-2 py-1 text-[12px]" aria-label="Scenario name" />
        <Btn variant="soft" onClick={() => ops.addScenario(name, a, squad)}>
          Save {squad ? 'shared' : 'private'} scenario
        </Btn>
      </div>
      <Note>Your actual Cash Path never changes. Snapshot v{current(ws).version} stays {current(ws).hash.slice(0, 10)}.</Note>
      {ws.scenarios.length > 0 && (
        <Section title="Saved scenarios">
          {ws.scenarios.map((s) => {
            const p = cashNow(scenarioState(state, s.assumptions), mode)
            const votes = ws.votes.filter((v) => v.scenarioId === s.id)
            return (
              <div key={s.id} className="rounded-lg border border-line p-2.5 text-[12px]">
                <div className="flex justify-between">
                  <b>{s.name}</b>
                  <Pill tone={s.shared ? 'cyan' : 'mut'}>{s.shared ? 'shared · squad' : 'private'}</Pill>
                </div>
                <div className="text-mut">
                  base v{s.baseVersion} · low {f.money(p.low, { compact: true })} · by {s.createdBy}
                </div>
                {s.shared && (
                  <div className="mt-1 flex items-center gap-2 text-[11px]">
                    <Btn onClick={() => ops.vote(s.id, 'support')}>Support</Btn>
                    <Btn onClick={() => ops.vote(s.id, 'concern')}>Concern</Btn>
                    <span className="text-mut">
                      Advisory only · {votes.filter((v) => v.choice === 'support').length} support / {votes.filter((v) => v.choice === 'concern').length} concern — never an approval
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </Section>
      )}
    </Panel>
  )
}

function Compare() {
  const f = useFmt()
  const ws = useWorkspace()
  const { state } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  return (
    <NeedRun>
      {(r) => (
        <Panel kicker="Module 14 · Scenario Comparison" title="Baseline, plans, alternatives and scenarios" icon={<Scale size={18} />}>
          <Table
            caption="Comparison"
            head={['World', 'Actions', 'Min', 'Breach', 'Cost', 'End', 'Robust (worst stress)']}
            rows={[
              ...r.alternatives.map((a) => [a.label, a.codes.join('+') || '—', f.money(a.metrics.low, { compact: true }), a.metrics.firstBreachDay ? `D${a.metrics.firstBreachDay}` : '—', f.money(a.metrics.costMinor, { compact: true }), f.money(a.metrics.ending, { compact: true }), a.id === 'primary' && r.stress ? f.money(Math.min(...r.stress.rows.map((x) => x.planLow)), { compact: true }) : '—']),
              ...ws.scenarios.map((s) => {
                const p = cashNow(scenarioState(state, s.assumptions), mode)
                return [`Scenario · ${s.name}`, '—', f.money(p.low, { compact: true }), p.firstBreachDay ? `D${p.firstBreachDay}` : '—', '—', f.money(p.ending, { compact: true }), '—']
              }),
            ]}
          />
          <Note>Trade-off: lower cost plans keep cash non-negative but leave a larger reserve gap; the optional facility closes the gap at extra financing cost and a later repayment.</Note>
          <CombinationSimulator run={r} />
        </Panel>
      )}
    </NeedRun>
  )
}

/** Evaluate any owner-chosen combination of eligible interventions with the independent verifier (conditional). */
function CombinationSimulator({ run }: { run: CoreRun }) {
  const f = useFmt()
  const { state } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  const [codes, setCodes] = useState<string[]>([])
  const cands = run.discovery.candidates
  const shown = cands.filter((c) => !c.options.some((o) => o.continuous)).slice(0, 12)
  const ev = useMemo(() => {
    const sel = cands.filter((c) => codes.includes(c.code) && c.eligibility === 'eligible').map((c) => ({ candidateId: c.id, optionKey: c.options[0].key }))
    return evaluatePlan(state, cands, sel, mode)
  }, [codes, cands, state, mode])
  const reserve = state.policy.reserveMinor
  return (
    <Section title="Simulate a combination (conditional · original unchanged)">
      <div className="flex flex-wrap gap-1.5">
        {shown.map((c) => {
          const on = codes.includes(c.code)
          const ok = c.eligibility === 'eligible'
          return (
            <button key={c.id} disabled={!ok} aria-pressed={on} onClick={() => setCodes(on ? codes.filter((x) => x !== c.code) : [...codes, c.code])} title={ok ? c.title : `${c.title} — ${c.eligibility.replace('_', ' ')}`} className={cx('rounded-lg border px-2.5 py-1 text-[12px] font-semibold', on ? 'border-violet/60 bg-violet/15 text-violet' : 'border-line text-ink', !ok && 'cursor-not-allowed opacity-40')}>
              {c.code}
              {!ok && <span className="ms-1 text-[10px] uppercase">{c.eligibility.replace('_', ' ')}</span>}
            </button>
          )
        })}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Minimum" value={f.money(ev.low, { compact: true })} sub={`D${ev.lowDay}`} tone={ev.low < 0 ? 'critical' : ev.low < reserve ? 'watch' : 'safe'} />
        <Stat label="Reserve gap" value={f.money(ev.reserveGap, { compact: true })} tone={ev.reserveGap > 0 ? 'watch' : 'safe'} />
        <Stat label="Economic cost" value={f.money(ev.costMinor, { compact: true })} />
        <Stat label="Ending" value={f.money(ev.ending, { compact: true })} />
      </div>
      <Note>
        {codes.length ? codes.join('+') : 'No action'} · {ev.reserveGap > 0 ? 'target unmet — conditional on counterparty agreement' : 'reserve held on every day (conditional)'}. Evaluated by the independent verifier on snapshot v{run.snapshotVersion}; the canonical Cash Path is not modified.
      </Note>
    </Section>
  )
}

function Stress() {
  const f = useFmt()
  const { state } = usePaths()
  return (
    <NeedRun>
      {(r) => (
        <Panel kicker="N08 · stress testing & robust optimization" title="How fragile is the plan?" icon={<Waves size={18} />}>
          {!r.stress && <Note>Stress tests run on 13-week plans with at least one action.</Note>}
          {r.stress && (
            <>
              <Table caption="Deterministic shocks" head={['Shock', 'Baseline low', 'Plan low', 'Breach', 'Reserve held']} rows={[...r.stress.rows, ...r.stress.failures].map((x) => [x.label, f.money(x.baselineLow, { compact: true }), f.money(x.planLow, { compact: true }), x.planBreachDay ? `D${x.planBreachDay}` : '—', x.planTargetMet ? '✓' : '✕'])} />
              {r.monteCarlo && (
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="P5 low" value={f.money(r.monteCarlo.p5, { compact: true })} tone={r.monteCarlo.p5 < 0 ? 'critical' : 'watch'} />
                  <Stat label="P50 low" value={f.money(r.monteCarlo.p50, { compact: true })} />
                  <Stat label="P(reserve breach)" value={`${Math.round(r.monteCarlo.pBreach * 100)}%`} sub={`P(negative) ${Math.round(r.monteCarlo.pNegative * 100)}%`} />
                </div>
              )}
              {r.monteCarlo && <Note>Monte Carlo assumptions (disclosed, not calibrated): {r.monteCarlo.assumptions.join('; ')}.</Note>}
            </>
          )}
          <Section title="Robust MILP (policy-controlled)">
            <div className="flex flex-wrap gap-2">
              {['late14', 'cost10', 'decline30'].map((id) => {
                const on = state.policy.robustScenarios.includes(id)
                return (
                  <Btn key={id} variant={on ? 'soft' : 'ghost'} aria-pressed={on} onClick={() => ops.setRobust(on ? state.policy.robustScenarios.filter((x) => x !== id) : [...state.policy.robustScenarios, id])}>
                    {on ? '✓ ' : ''}
                    {id}
                  </Btn>
                )
              })}
            </div>
            <Note>Enabling a robust scenario changes policy (new snapshot) and adds C(t,s) ≥ R rows for every scenario to the same MILP.</Note>
            {r.alternatives.filter((a) => a.kind === 'robust').map((a) => (
              <KV key={a.id} k={a.label} v={`${a.codes.join('+')} · min ${f.money(a.metrics.low, { compact: true })} · ${a.targetMet ? 'target met' : 'unmet'}`} />
            ))}
          </Section>
        </Panel>
      )}
    </NeedRun>
  )
}

function Chain() {
  const f = useFmt()
  const [sp, setSp] = useSearchParams()
  const mode = useStore((s) => s.ui.mode)
  const { base, state } = usePaths()
  const evs = state.events.filter((e) => !e.cancelled && e.dueDate > state.business.asOf).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))
  const id = sp.get('event') || evs.find((e) => base.firstBreachDay && Math.abs(Date.parse(e.dueDate) - Date.parse(base.days[base.firstBreachDay - 1].date)) < 1)?.id || evs[0]?.id
  const cr = id ? chainReaction(state, mode, id) : null
  const g = useMemo(() => decisionGraph(state, mode), [state, mode])
  const without = cr ? cashNow({ ...state, events: state.events.map((e) => (e.id === id ? { ...e, cancelled: true } : e)) }, mode) : null
  return (
    <Panel kicker="N06 · Business Decision Graph" title="Financial Chain Reaction" icon={<Network size={18} />}>
      <select value={id} onChange={(e) => setSp({ event: e.target.value })} className="rounded-lg border border-line bg-bg px-2 py-1.5 text-[12px]" aria-label="Event">
        {evs.map((e) => (
          <option key={e.id} value={e.id}>
            {e.id} · {e.label} · {e.dueDate}
          </option>
        ))}
      </select>
      {cr && without && (
        <>
          <LineChart series={[{ id: 'w', values: base.days.map((d) => d.closing / 100), color: '#65DDE6', label: 'with event' }, { id: 'o', values: without.days.map((d) => d.closing / 100), color: '#E8B75A', dash: '4 3', label: 'without event' }]} reserve={state.policy.reserveMinor / 100} marker={cr.day - 1} />
          <Note>{cr.narrative}</Note>
          <KV k="Exact delta per affected day" v={`${f.money(cr.deltaMinor, { sign: true })} · D${cr.affectedFrom}–D${cr.affectedTo}`} />
          <KV k="Projected low with / without" v={`${f.money(cr.kpi.lowAfter)} / ${f.money(cr.kpi.lowBefore)}`} />
          <KV k="First breach with / without" v={`${cr.kpi.breachAfter ?? '—'} / ${cr.kpi.breachBefore ?? '—'}`} />
          <KV k="Counterparty" v={cr.counterparty} />
          <KV k="Interventions on this event" v={cr.interventions.join(', ') || 'none (mandatory or no agreement)'} />
          {cr.obligationsAtRisk.length > 0 && <Table caption="Later obligations below reserve" head={['Event', 'Day', 'Amount', 'Balance after']} rows={cr.obligationsAtRisk.slice(0, 8).map((o) => [o.id, `D${o.day}`, f.money(o.amountMinor), f.money(o.balanceAfter)])} />}
        </>
      )}
      <Section title={`Decision graph · ${g.nodes.length} nodes · ${g.edges.length} edges up to the low point`}>
        <div className="flex flex-wrap gap-1">
          {g.nodes.slice(0, 24).map((n) => (
            <span key={n.id} className={cx('rounded-md border px-1.5 py-0.5 text-[10.5px]', n.type === 'kpi' ? 'border-critical/40 text-critical' : n.type === 'constraint' ? 'border-watch/40 text-watch' : n.type === 'intervention' ? 'border-violet/40 text-violet' : n.type === 'counterparty' ? 'border-cyan/30 text-cyan' : 'border-line text-mut')}>
              {n.label}
            </span>
          ))}
        </div>
        <div className="text-[11px] text-dim">No unsupported causal claim: deltas are exact model arithmetic.</div>
      </Section>
    </Panel>
  )
}

function PlanPanel() {
  const f = useFmt()
  const nav = useNavigate()
  const ws = useWorkspace()
  const { run, state } = usePaths()
  const plan = ws.plans.filter((p) => p.status !== 'superseded').pop()
  return (
    <Panel kicker="Module 12 · Recovery + Protection Plan" title={plan ? `${plan.id} · ${plan.codes.join(' + ')}` : 'No plan selected'} icon={<ShieldCheck size={18} />}>
      {plan ? (
        <>
          <div className="flex gap-1.5">
            <Pill tone={plan.status === 'selected' ? 'safe' : 'watch'}>{plan.status.replace('_', ' ')}</Pill>
            <Pill tone={plan.targetMet ? 'safe' : 'watch'}>{plan.targetMet ? 'target met' : 'target unmet'}</Pill>
          </div>
          {plan.staleReason && <Note tone="warn">{plan.staleReason}</Note>}
          <KV k="Frozen against snapshot" v={`v${plan.snapshotVersion} · ${plan.snapshotHash.slice(0, 12)}`} />
          <KV k="Min / gap / cost" v={`${f.money(plan.metrics.low)} / ${f.money(plan.metrics.reserveGap)} / ${f.money(plan.metrics.costMinor)}`} />
          <KV k="Actions" v={ws.actions.filter((a) => a.planId === plan.id).map((a) => `${a.code}:${a.status}`).join(' · ')} />
          <Btn variant="primary" onClick={() => nav('/ops/actions')}>
            Review actions
          </Btn>
        </>
      ) : (
        <Note>Select the primary plan or an alternative in CORE or Worlds.</Note>
      )}
      {run && plan && plan.snapshotHash !== current(ws).hash && <Btn onClick={() => ops.selectPlan()}>Refresh plan from re-optimized run</Btn>}
      <Section title="Conditional plan path">
        {run && <LineChart series={[{ id: 'p', values: cashNow(state, 'safety', planLines(run, plan?.codes)).days.map((d) => d.closing / 100), color: '#A98BFF', label: 'plan' }]} reserve={state.policy.reserveMinor / 100} height={110} />}
        <div className="text-[11px] text-dim">Balance on D40 with plan: {run ? f.money(balanceOn(cashNow(state, 'safety', planLines(run, plan?.codes)), 40)) : '—'}</div>
      </Section>
      <Sigma size={0} />
    </Panel>
  )
}
