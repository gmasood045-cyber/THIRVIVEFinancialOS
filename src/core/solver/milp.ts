// N05 Formal Mathematical Solver: MILP built from the canonical twin and solved with HiGHS (WebAssembly).
// Lexicographic stages per spec B03. Variables x(i,k) ∈ {0,1} for intervention options, q ∈ ℤ≥0 for revolving
// draws, n ≥ 0 (max negative cash) and g ≥ 0 (max reserve gap) in diagnostic mode.
//   strict:     C(t) = B(t) + Σ E(i,k,t)·x(i,k) ≥ R  ∀t        lex min (cost, actions, stable-id)
//   diagnostic: n ≥ −C(t), g ≥ R − C(t)                         lex min (n, g, cost, actions, stable-id)
import { baseLines, extendedLines, openingBalance } from '../cash.ts'
import type { Candidate, Exclusion } from '../discovery.ts'
import type { BusinessState, CashLine, PathMode } from '../types.ts'
import { addDays, diffDays } from '../util.ts'
import type { Selection } from './verify.ts'

export type SolverStatus = 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'UNKNOWN' | 'TIME_LIMIT' | 'ERROR'

export interface LPResult {
  status: SolverStatus
  raw: string
  objective: number | null
  values: Record<string, number>
  mipGap: number | null
  dualBound: number | null
  ms: number
}

export interface LPSolver {
  name: string
  version: string
  solve(lp: string, o: { timeLimitSec: number }): LPResult
}

const RAW: Record<number, string> = { 0: 'Not Set', 1: 'Load error', 2: 'Model error', 3: 'Presolve error', 4: 'Solve error', 5: 'Postsolve error', 6: 'Empty', 7: 'Optimal', 8: 'Infeasible', 9: 'Primal infeasible or unbounded', 10: 'Unbounded', 11: 'Bound on objective reached', 12: 'Target for objective reached', 13: 'Time limit reached', 14: 'Iteration limit reached', 15: 'Unknown', 16: 'Solution limit reached', 17: 'Interrupted', 18: 'Memory limit reached' }
export function mapStatus(code: number): SolverStatus {
  if (code === 7) return 'OPTIMAL'
  if (code === 8) return 'INFEASIBLE'
  if (code === 13) return 'TIME_LIMIT'
  if (code >= 1 && code <= 5) return 'ERROR'
  return 'UNKNOWN'
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
const PRIMAL_SOLUTION_FEASIBLE = 2

/** Adapter over the highs-js persistent API (Node and browser/worker share this code). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createHighsSolver(highs: any): LPSolver {
  return {
    name: 'HiGHS MILP (WebAssembly)',
    version: String(highs?.version?.string ?? 'unknown'),
    solve(lp, o) {
      const t0 = now()
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return highs.withModel({ format: 'lp', data: lp }, (m: any) => {
          m.options.set('output_flag', false)
          m.options.set('time_limit', o.timeLimitSec)
          m.options.set('mip_rel_gap', 0)
          m.options.set('mip_abs_gap', 0)
          m.run()
          const code = Number(m.getModelStatus())
          let status = mapStatus(code)
          const info = (k: string): number | null => {
            try {
              return Number(m.info.get(k))
            } catch {
              return null
            }
          }
          const ps = info('primal_solution_status')
          const hasSolution = status === 'OPTIMAL' || ps === PRIMAL_SOLUTION_FEASIBLE
          const values: Record<string, number> = {}
          if (hasSolution) {
            const sol = m.getSolution()
            const cv: ArrayLike<number> = sol.colValue
            for (let i = 0; i < cv.length; i++) values[m.getColName(i)] = cv[i]
          }
          if (status === 'TIME_LIMIT' && hasSolution) status = 'FEASIBLE'
          return {
            status,
            raw: RAW[code] ?? String(code),
            objective: hasSolution ? info('objective_function_value') : null,
            values,
            mipGap: info('mip_gap'),
            dualBound: info('mip_dual_bound'),
            ms: now() - t0,
          }
        })
      } catch (e) {
        return { status: 'ERROR', raw: String(e), objective: null, values: {}, mipGap: null, dualBound: null, ms: now() - t0 }
      }
    },
  }
}

/** Test/diagnostic adapter that returns a fixed status (T11: timeout injection). */
export function injectedSolver(status: SolverStatus, raw: string): LPSolver {
  return { name: 'Injected status (test)', version: 'test', solve: () => ({ status, raw, objective: null, values: {}, mipGap: null, dualBound: null, ms: 0 }) }
}

// ---------------------------------------------------------------- problem construction

export type ObjectiveKind = 'reserve_protection' | 'max_value' | 'min_disruption_target' | 'growth_timing'

export interface DVar {
  name: string
  candidateId: string
  code: string
  optionKey: string
  type: 'bin' | 'int'
  ub: number
  cost: number
  value: number
  disruption: number
  effort: number
  debt: number
  action: boolean
  E: number[]
  label: string
}

export interface RobustScenario {
  id: string
  label: string
  transform: (l: CashLine) => CashLine | null
}

export interface Problem {
  id: string
  mode: PathMode
  horizonDays: number
  rowDays: number[]
  B: number[]
  reserve: number
  vars: DVar[]
  groups: string[][]
  conflicts: [string[], string[]][]
  links: { q: string; y: string; ub: number }[]
  debtLimit: number | null
  maxActions: number | null
  effortCap: number | null
  valueTarget: number | null
  objective: ObjectiveKind
  robust: { id: string; label: string; B: number[]; E: Record<string, number[]> }[]
  extraRows: string[]
  candidates: Candidate[]
  exclusions: Exclusion[]
}

const M = (minor: number) => minor / 100

function cumulative(deltaByDay: Map<number, number>, rowDays: number[]): number[] {
  const days = [...deltaByDay.keys()].sort((a, b) => a - b)
  const out: number[] = []
  let acc = 0
  let j = 0
  for (const r of rowDays) {
    while (j < days.length && days[j] <= r) acc += deltaByDay.get(days[j++])!
    out.push(acc)
  }
  return out
}

export interface BuildOptions {
  mode: PathMode
  objective: ObjectiveKind
  horizonDays?: number
  valueTargetMinor?: number | null
  robust?: RobustScenario[]
  extraRows?: string[]
}

export function buildProblem(state: BusinessState, candidates: Candidate[], exclusions: Exclusion[], o: BuildOptions): Problem {
  const asOf = state.business.asOf
  const eligible = candidates.filter((c) => c.eligibility === 'eligible')
  let T = o.horizonDays ?? state.business.horizonDays
  // Terminal obligations are retained: extend the grid to the latest dated effect of any option (cap ~3 years).
  for (const c of eligible) for (const op of c.options) for (const l of op.lines) if (l.day > T && l.day <= 1100) T = l.day
  for (const c of eligible) for (const op of c.options) if (op.continuous) T = Math.max(T, Math.min(1100, diffDays(op.continuous.repaymentDate, asOf)))
  const base = T > state.business.horizonDays ? extendedLines(state, o.mode, addDays(asOf, T)) : baseLines(state, o.mode)
  const baseDelta = new Map<number, number>()
  for (const l of base) if (l.day >= 1 && l.day <= T) baseDelta.set(l.day, (baseDelta.get(l.day) ?? 0) + l.amountMinor)
  const daySet = new Set<number>([1, ...baseDelta.keys()])
  const vars: DVar[] = []
  const groups: string[][] = []
  const links: Problem['links'] = []
  const varDeltas: Map<number, number>[] = []
  let n = 0
  for (const c of eligible) {
    const g: string[] = []
    for (const op of c.options) {
      n++
      if (op.continuous) {
        const y = `y${n}`
        const q = `q${n}`
        const dy = new Map<number, number>()
        const dq = new Map<number, number>()
        const dd = diffDays(op.continuous.drawDate, asOf)
        const rd = diffDays(op.continuous.repaymentDate, asOf)
        if (op.continuous.feeMinor) dy.set(dd, -op.continuous.feeMinor)
        dq.set(dd, 100)
        dq.set(rd, (dq.get(rd) ?? 0) - 100 * (1 + op.continuous.rate))
        daySet.add(dd)
        daySet.add(rd)
        vars.push({ name: y, candidateId: c.id, code: c.code, optionKey: op.key, type: 'bin', ub: 1, cost: M(op.continuous.feeMinor), value: 0, disruption: c.disruption, effort: c.effortHours, debt: 0, action: true, E: [], label: `${c.code} use facility` })
        vars.push({ name: q, candidateId: c.id, code: c.code, optionKey: op.key, type: 'int', ub: Math.floor(M(op.continuous.maxMinor)), cost: op.continuous.rate, value: 0, disruption: 0, effort: 0, debt: 1, action: false, E: [], label: `${c.code} drawn amount (EGP)` })
        varDeltas.push(dy, dq)
        links.push({ q, y, ub: Math.floor(M(op.continuous.maxMinor)) })
        g.push(y)
      } else {
        const x = `x${n}`
        const d = new Map<number, number>()
        for (const l of op.lines) {
          if (l.day < 1 || l.day > T) continue
          d.set(l.day, (d.get(l.day) ?? 0) + l.amountMinor)
          daySet.add(l.day)
        }
        vars.push({ name: x, candidateId: c.id, code: c.code, optionKey: op.key, type: 'bin', ub: 1, cost: M(op.costMinor), value: M(op.valueMinor), disruption: c.disruption, effort: c.effortHours, debt: M(c.debtMinor), action: true, E: [], label: `${c.code}: ${op.label}` })
        varDeltas.push(d)
        g.push(x)
      }
    }
    if (g.length) groups.push(g)
  }
  const rowDays = [...daySet].filter((d) => d >= 1 && d <= T).sort((a, b) => a - b)
  const opening = openingBalance(state)
  const B = cumulative(baseDelta, rowDays).map((v) => M(opening + v))
  vars.forEach((v, i) => (v.E = cumulative(varDeltas[i], rowDays).map(M)))
  const conflicts: [string[], string[]][] = []
  for (const c of eligible)
    for (const other of c.conflictsWith) {
      const b = eligible.find((x) => x.id === other)
      if (!b || c.id > b.id) continue
      conflicts.push([vars.filter((v) => v.candidateId === c.id && v.action).map((v) => v.name), vars.filter((v) => v.candidateId === b.id && v.action).map((v) => v.name)])
    }
  const robust = (o.robust ?? []).map((sc) => {
    const bd = new Map<number, number>()
    for (const l of base) {
      const t = sc.transform(l)
      if (t && t.day >= 1 && t.day <= T) bd.set(t.day, (bd.get(t.day) ?? 0) + t.amountMinor)
    }
    const E: Record<string, number[]> = {}
    let k = 0
    for (const c of eligible)
      for (const op of c.options) {
        k++
        if (op.continuous) continue
        const d = new Map<number, number>()
        for (const l of op.lines) {
          const t = sc.transform(l)
          if (t && t.day >= 1 && t.day <= T) d.set(t.day, (d.get(t.day) ?? 0) + t.amountMinor)
        }
        E[`x${k}`] = cumulative(d, rowDays).map(M)
      }
    for (const v of vars) if (!E[v.name]) E[v.name] = v.E
    return { id: sc.id, label: sc.label, B: cumulative(bd, rowDays).map((v) => M(opening + v)), E }
  })
  return {
    id: `P-${state.business.id}-${o.objective}-${o.mode}`,
    mode: o.mode,
    horizonDays: T,
    rowDays,
    B,
    reserve: M(state.policy.reserveMinor),
    vars,
    groups,
    conflicts,
    links,
    debtLimit: state.policy.debtLimitMinor ? M(state.policy.debtLimitMinor) : null,
    maxActions: state.policy.maxActionsPerPlan,
    effortCap: state.policy.effortCapacityHours,
    valueTarget: o.valueTargetMinor ? M(o.valueTargetMinor) : null,
    objective: o.objective,
    robust,
    extraRows: o.extraRows ?? [],
    candidates,
    exclusions,
  }
}

// ---------------------------------------------------------------- LP text (CPLEX LP format)

const num = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6
  return Number.isInteger(r) ? String(r) : r.toFixed(6).replace(/0+$/, '')
}
export function lin(terms: [number, string][]): string {
  const parts = terms.filter(([c]) => Math.abs(c) > 1e-12).map(([c, v], i) => `${c < 0 ? '- ' : i ? '+ ' : ''}${num(Math.abs(c))} ${v}`)
  return parts.length ? parts.join(' ') : '0 zero'
}

export type Target = 'reserve' | 'nonneg' | 'slack'
export interface Stage {
  name: string
  sense: 'min' | 'max'
  expr: [number, string][]
}

export function stageExprs(p: Problem) {
  const act = p.vars.filter((v) => v.action)
  const sorted = [...act].sort((a, b) => (a.code + '|' + a.optionKey < b.code + '|' + b.optionKey ? -1 : 1))
  // Lexicographically smallest sorted id set among equal-size ties ⇔ max Σ 2^(N−1−j)·x_j.
  const tie: [number, string][] = sorted.length <= 30 ? sorted.map((v, i) => [Math.pow(2, sorted.length - 1 - i), v.name]) : []
  return {
    n: [[1, 'n']] as [number, string][],
    g: [[1, 'g']] as [number, string][],
    cost: p.vars.map((v) => [v.cost, v.name]) as [number, string][],
    count: act.map((v) => [1, v.name]) as [number, string][],
    value: p.vars.map((v) => [v.value, v.name]) as [number, string][],
    disruption: act.map((v) => [v.disruption, v.name]) as [number, string][],
    tie,
  }
}

export function buildLP(p: Problem, target: Target, objective: Stage, fixes: string[], opts: { withValueTarget?: boolean } = {}): string {
  const L: string[] = []
  L.push(`\\ THIRVIVE CORE ${p.id} · ${p.rowDays.length} dated balance rows over D1-D${p.horizonDays} · reserve ${p.reserve}`)
  for (const v of p.vars) L.push(`\\ ${v.name} = ${v.label.replace(/\n/g, ' ')}`)
  L.push(objective.sense === 'min' ? 'Minimize' : 'Maximize')
  L.push(` obj: ${lin(objective.expr)}`)
  L.push('Subject To')
  const scen = [{ id: 'base', B: p.B, E: Object.fromEntries(p.vars.map((v) => [v.name, v.E])) as Record<string, number[]> }, ...p.robust.map((r) => ({ id: r.id, B: r.B, E: r.E }))]
  for (const s of scen) {
    p.rowDays.forEach((d, k) => {
      const terms: [number, string][] = p.vars.map((v) => [s.E[v.name]?.[k] ?? 0, v.name])
      const tag = `${s.id}_d${d}`
      if (target === 'reserve') L.push(` res_${tag}: ${lin(terms)} >= ${num(p.reserve - s.B[k])}`)
      else if (target === 'nonneg') L.push(` nn_${tag}: ${lin(terms)} >= ${num(-s.B[k])}`)
      else {
        L.push(` neg_${tag}: ${lin([[1, 'n'], ...terms])} >= ${num(-s.B[k])}`)
        L.push(` gap_${tag}: ${lin([[1, 'g'], ...terms])} >= ${num(p.reserve - s.B[k])}`)
      }
    })
  }
  p.groups.forEach((g, i) => g.length > 1 && L.push(` one_${i}: ${lin(g.map((v) => [1, v]))} <= 1`))
  p.conflicts.forEach(([a, b], i) => L.push(` conf_${i}: ${lin([...a, ...b].map((v) => [1, v]))} <= 1`))
  p.links.forEach((l, i) => L.push(` link_${i}: ${lin([[1, l.q], [-l.ub, l.y]])} <= 0`))
  const debtTerms = p.vars.filter((v) => v.debt).map((v) => [v.debt, v.name] as [number, string])
  if (p.debtLimit !== null && debtTerms.length) L.push(` debt: ${lin(debtTerms)} <= ${num(p.debtLimit)}`)
  if (p.maxActions !== null) L.push(` maxact: ${lin(p.vars.filter((v) => v.action).map((v) => [1, v.name]))} <= ${p.maxActions}`)
  if (p.effortCap !== null && p.vars.some((v) => v.effort)) L.push(` effort: ${lin(p.vars.filter((v) => v.effort).map((v) => [v.effort, v.name]))} <= ${num(p.effortCap)}`)
  if (opts.withValueTarget && p.valueTarget !== null) L.push(` valuetarget: ${lin(p.vars.map((v) => [v.value, v.name]))} >= ${num(p.valueTarget)}`)
  for (const r of p.extraRows) L.push(` ${r}`)
  fixes.forEach((f) => L.push(` ${f}`))
  L.push('Bounds')
  L.push(' zero = 0')
  if (target === 'slack') {
    L.push(' n >= 0')
    L.push(' g >= 0')
  }
  for (const v of p.vars) if (v.type === 'int') L.push(` 0 <= ${v.name} <= ${v.ub}`)
  const bins = p.vars.filter((v) => v.type === 'bin').map((v) => v.name)
  if (bins.length) L.push('Binary', ' ' + bins.join(' '))
  const ints = p.vars.filter((v) => v.type === 'int').map((v) => v.name)
  if (ints.length) L.push('General', ' ' + ints.join(' '))
  L.push('End')
  return L.join('\n')
}

// ---------------------------------------------------------------- lexicographic solve

export interface StageReport {
  name: string
  sense: 'min' | 'max'
  status: SolverStatus
  raw: string
  objective: number | null
  mipGap: number | null
  dualBound: number | null
  ms: number
}

export interface SolverRun {
  runId: string
  engine: string
  engineVersion: string
  mode: 'strict' | 'diagnostic' | 'nonneg'
  objective: ObjectiveKind
  status: SolverStatus
  targetMet: boolean | null
  partial: boolean
  selection: Selection[]
  selectedCodes: string[]
  stages: StageReport[]
  elapsedMs: number
  eligibleCodes: string[]
  excluded: { code: string; reason: string }[]
  proof: string
  lp: string
  values: { n: number | null; g: number | null; cost: number | null; value: number | null; count: number | null }
  injected?: string
}

export function stagesFor(p: Problem, mode: 'strict' | 'diagnostic' | 'nonneg'): Stage[] {
  const e = stageExprs(p)
  const tail: Stage[] = [
    { name: 'min economic cost', sense: 'min', expr: e.cost },
    { name: 'min action count', sense: 'min', expr: e.count },
  ]
  if (e.tie.length) tail.push({ name: 'stable-id tie-break', sense: 'max', expr: e.tie })
  if (mode === 'diagnostic') {
    const head: Stage[] = [
      { name: 'min max negative cash (n)', sense: 'min', expr: e.n },
      { name: 'min max reserve gap (g)', sense: 'min', expr: e.g },
    ]
    if (p.objective !== 'reserve_protection') head.push({ name: 'max value', sense: 'max', expr: e.value })
    return [...head, ...tail]
  }
  if (p.objective === 'max_value' || p.objective === 'growth_timing') return [{ name: p.objective === 'growth_timing' ? 'max growth value (earliest feasible start)' : 'max recovered value', sense: 'max', expr: e.value }, ...tail]
  if (p.objective === 'min_disruption_target') return [{ name: 'min disruption (savings target met)', sense: 'min', expr: e.disruption }, ...tail]
  return tail
}

export function solveLex(solver: LPSolver, p: Problem, mode: 'strict' | 'diagnostic' | 'nonneg', o: { timeLimitSec?: number; runTag?: string; ignoreValueTarget?: boolean } = {}): SolverRun {
  const t0 = now()
  const target: Target = mode === 'strict' ? 'reserve' : mode === 'nonneg' ? 'nonneg' : 'slack'
  const stages = stagesFor(p, mode)
  const fixes: string[] = []
  const reports: StageReport[] = []
  let last: LPResult | null = null
  let lp = ''
  let status: SolverStatus = 'OPTIMAL'
  const withValueTarget = p.objective === 'min_disruption_target' && mode === 'strict' && !o.ignoreValueTarget
  const excluded = p.candidates.filter((c) => c.eligibility !== 'eligible').map((c) => ({ code: c.code, reason: c.reasons.join(' ') }))
  if (!p.vars.length) {
    // Empty decision set: evaluate the baseline directly against every dated row (no solver claim needed).
    const minC = Math.min(...p.B)
    const ok = mode === 'strict' ? minC >= p.reserve - 1e-9 && !(withValueTarget && (p.valueTarget ?? 0) > 0) : mode === 'nonneg' ? minC >= -1e-9 : true
    const g0 = Math.max(0, p.reserve - minC)
    return {
      runId: `RUN-${o.runTag ?? ''}${mode[0].toUpperCase()}-EMPTY`,
      engine: 'Direct evaluation (no eligible interventions)',
      engineVersion: '-',
      mode,
      objective: p.objective,
      status: ok ? 'OPTIMAL' : 'INFEASIBLE',
      targetMet: mode === 'diagnostic' ? g0 === 0 : ok,
      partial: mode === 'diagnostic' && g0 > 0,
      selection: [],
      selectedCodes: [],
      stages: [],
      elapsedMs: now() - t0,
      eligibleCodes: [],
      excluded,
      proof: ok ? 'No decision variables; the baseline itself satisfies the modeled constraints.' : 'No eligible interventions exist and the baseline violates the target on at least one dated row: infeasible by direct evaluation.',
      lp: '',
      values: { n: Math.max(0, -minC), g: g0, cost: 0, value: 0, count: 0 },
    }
  }
  for (const st of stages) {
    lp = buildLP(p, target, st, fixes, { withValueTarget })
    const r = solver.solve(lp, { timeLimitSec: o.timeLimitSec ?? 10 })
    reports.push({ name: st.name, sense: st.sense, status: r.status, raw: r.raw, objective: r.objective, mipGap: r.mipGap, dualBound: r.dualBound, ms: r.ms })
    if (r.status !== 'OPTIMAL') {
      if (r.status === 'FEASIBLE' && r.objective !== null) {
        last = r
        status = 'FEASIBLE'
      } else status = last ? 'FEASIBLE' : r.status
      break
    }
    last = r
    const v = r.objective ?? 0
    const tol = 1e-6 * Math.max(1, Math.abs(v)) + 1e-6
    fixes.push(`fix_${fixes.length + 1}: ${lin(st.expr)} ${st.sense === 'min' ? '<=' : '>='} ${num(st.sense === 'min' ? v + tol : v - tol)}`)
  }
  const vals = last?.values ?? {}
  const selection: Selection[] = []
  for (const v of p.vars) {
    if (!v.action || (vals[v.name] ?? 0) <= 0.5) continue
    const link = p.links.find((l) => l.y === v.name)
    if (link) {
      const q = Math.round(vals[link.q] ?? 0)
      if (q > 0) selection.push({ candidateId: v.candidateId, optionKey: v.optionKey, amountMinor: q * 100 })
    } else selection.push({ candidateId: v.candidateId, optionKey: v.optionKey })
  }
  const ok = status === 'OPTIMAL' || status === 'FEASIBLE'
  const selectedCodes = [...new Set(selection.map((s) => p.vars.find((v) => v.candidateId === s.candidateId)!.code))].sort()
  const e = stageExprs(p)
  const evalExpr = (expr: [number, string][]) => (last ? expr.reduce((s, [c, nm]) => s + c * (vals[nm] ?? 0), 0) : null)
  const nv = mode === 'diagnostic' && last ? Math.max(0, vals.n ?? 0) : null
  const gv = mode === 'diagnostic' && last ? Math.max(0, vals.g ?? 0) : null
  let targetMet: boolean | null = null
  if (mode !== 'diagnostic') targetMet = ok ? true : status === 'INFEASIBLE' ? false : null
  else if (last) targetMet = (gv ?? 1) <= 1e-6
  const lastR = reports[reports.length - 1]
  const codes = [...new Set(p.vars.filter((v) => v.action).map((v) => v.code))]
  const scope = `Scope: modeled interventions {${codes.join(', ') || '∅'}}, ${p.rowDays.length} dated balance rows, D1–D${p.horizonDays}${p.robust.length ? `, robust scenarios: ${p.robust.map((r) => r.label).join(', ')}` : ''}.`
  const proof =
    status === 'OPTIMAL'
      ? `HiGHS reported Optimal for all ${reports.length} lexicographic stages with mip_rel_gap = 0 and mip_abs_gap = 0 (within solver tolerances). Optimal for this modeled objective and constraint set only — not a universal optimum. ${scope}`
      : status === 'INFEASIBLE'
        ? `HiGHS proved the model infeasible at stage "${lastR?.name}".${mode === 'strict' ? ` No combination of eligible interventions keeps C(t) ≥ ${p.reserve} on every dated row.` : ''} ${scope}`
        : status === 'FEASIBLE'
          ? `Solution satisfies every constraint but lexicographic optimality is unproven (${lastR?.raw}; gap ${lastR?.mipGap ?? 'n/a'}, bound ${lastR?.dualBound ?? 'n/a'}). No optimality claim. ${scope}`
          : `Inconclusive (${lastR?.raw}). No optimality or infeasibility claim is made.${lastR?.dualBound !== null && lastR?.dualBound !== undefined && Number.isFinite(lastR.dualBound) ? ` Best bound reported: ${lastR.dualBound}.` : ' No bound available.'} ${scope}`
  return {
    runId: `RUN-${o.runTag ?? ''}${mode[0].toUpperCase()}-${selectedCodes.join('') || '0'}`,
    engine: solver.name,
    engineVersion: solver.version,
    mode,
    objective: p.objective,
    status,
    targetMet,
    partial: mode === 'diagnostic' && !!last && targetMet === false,
    selection: ok ? selection : [],
    selectedCodes: ok ? selectedCodes : [],
    stages: reports,
    elapsedMs: now() - t0,
    eligibleCodes: [...codes].sort(),
    excluded,
    proof,
    lp,
    values: { n: nv, g: gv, cost: evalExpr(e.cost), value: evalExpr(e.value), count: evalExpr(e.count) },
    injected: solver.name.startsWith('Injected') ? solver.name : undefined,
  }
}
