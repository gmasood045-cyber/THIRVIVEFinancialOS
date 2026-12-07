// THIRVIVE CORE pipeline: analyze → detect → objective → discover → construct → constrain → solve (strict, then
// diagnostic when strict is not satisfiable) → independently verify → oracle cross-check → benchmark →
// alternatives → explain. Deterministic; runs in Node (tests) and in a browser Web Worker.
import { discoverInterventions, type Candidate, type Discovery } from './discovery.ts'
import { constraintLibrary, detectState, selectObjective, type ConstraintDef, type ObjectiveSelection, type StateDetection } from './intel.ts'
import { runBeam, type BeamReport } from './solver/beam.ts'
import { buildProblem, injectedSolver, lin, solveLex, type LPSolver, type Problem, type SolverRun, type SolverStatus } from './solver/milp.ts'
import { runOracle, type OracleReport } from './solver/oracle.ts'
import { evaluatePlan, verifyPlan, type PlanEval, type Selection, type VerificationReport } from './solver/verify.ts'
import { monteCarlo, robustSet, stressTest, type MonteCarloResult, type StressRow } from './stress.ts'
import type { BusinessState, Minor, PathMode } from './types.ts'
import { addDays, fmtMoney, hashOf } from './util.ts'

export interface Metrics {
  low: Minor
  lowDay: number
  firstBreachDay: number | null
  reserveGap: Minor
  negativeShortfall: Minor
  costMinor: Minor
  valueMinor: Minor
  ending: Minor
  actionCount: number
}
export const metricsOf = (e: PlanEval): Metrics => ({ low: e.low, lowDay: e.lowDay, firstBreachDay: e.firstBreachDay, reserveGap: e.reserveGap, negativeShortfall: e.negativeShortfall, costMinor: e.costMinor, valueMinor: e.valueMinor, ending: e.ending, actionCount: e.actionCount })

export interface Alternative {
  id: string
  label: string
  kind: 'baseline' | 'primary' | 'next_best' | 'nonneg_min_cost' | 'with_financing' | 'robust' | 'stress' | 'growth'
  status: SolverStatus | 'EVALUATED'
  targetMet: boolean | null
  codes: string[]
  selection: Selection[]
  metrics: Metrics
  conditional: boolean
  note: string
  requiresEnabling?: string[]
}

export interface CoreRun {
  runId: string
  snapshotHash: string
  snapshotVersion: number
  mode: PathMode
  detection: StateDetection
  objective: ObjectiveSelection
  constraints: ConstraintDef[]
  discovery: Discovery
  problemSummary: { rows: number; vars: number; horizonDays: number; robust: string[] }
  strict: SolverRun
  diagnostic: SolverRun | null
  primary: { kind: 'strict' | 'diagnostic'; status: SolverStatus; targetMet: boolean | null; partial: boolean; label: string; codes: string[]; selection: Selection[]; metrics: Metrics | null }
  verification: VerificationReport | null
  oracle: OracleReport
  oracleAgrees: boolean | null
  beam: BeamReport
  beamMatchesMilp: boolean | null
  alternatives: Alternative[]
  stress: { rows: StressRow[]; failures: StressRow[] } | null
  monteCarlo: MonteCarloResult | null
  explanation: string[]
  timings: { totalMs: number; milpMs: number; oracleMs: number; beamMs: number; altMs: number }
  engine: { name: string; version: string }
}

export interface RunOptions {
  mode?: PathMode
  snapshotVersion?: number
  snapshotHash?: string
  timeLimitSec?: number
  inject?: { status: SolverStatus; raw: string }
  oracleMax?: number
  robust?: string[]
  skipExtras?: boolean
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export function primaryLabel(kind: 'strict' | 'diagnostic', status: SolverStatus, targetMet: boolean | null): string {
  if (status === 'ERROR') return 'ERROR — no result'
  if (status === 'UNKNOWN' || status === 'TIME_LIMIT') return `${status} — no optimality or infeasibility claim`
  if (kind === 'strict') return status === 'OPTIMAL' ? 'OPTIMAL — TARGET MET' : status === 'FEASIBLE' ? 'FEASIBLE — TARGET MET, optimality unproven' : 'INFEASIBLE'
  return targetMet ? 'DIAGNOSTIC — target met' : 'PARTIAL — TARGET UNMET (diagnostic best)'
}

export function runCore(state: BusinessState, baseSolver: LPSolver, o: RunOptions = {}): CoreRun {
  const t0 = now()
  const mode = o.mode ?? 'safety'
  const solver = o.inject ? injectedSolver(o.inject.status, o.inject.raw) : baseSolver
  const detection = detectState(state)
  const objective = selectObjective(state, detection)
  const constraints = constraintLibrary(state, objective)
  const evalEnd = addDays(state.business.asOf, objective.horizonDays)
  const discovery = discoverInterventions(state, mode, { includeGrowth: objective.includeGrowth, evalEnd })
  const relevant = (c: Candidate) => (objective.kind === 'max_value' ? c.kind === 'recover' || c.kind === 'reduce' : true)
  const cands = discovery.candidates.filter(relevant)
  const robustIds = o.robust ?? state.policy.robustScenarios
  const horizon = objective.horizonDays
  const problem: Problem = buildProblem(state, cands, discovery.exclusions, { mode, objective: objective.kind, horizonDays: horizon, valueTargetMinor: objective.valueTargetMinor, robust: robustSet(state, robustIds) })
  const tm = now()
  const tag = `${state.business.code}-`
  const strict = solveLex(solver, problem, 'strict', { timeLimitSec: o.timeLimitSec, runTag: tag })
  let diagnostic: SolverRun | null = null
  // Diagnostic only after strict is proven infeasible — or, labeled, when strict is inconclusive.
  if (strict.status === 'INFEASIBLE' || strict.status === 'UNKNOWN' || strict.status === 'TIME_LIMIT') diagnostic = solveLex(solver, problem, 'diagnostic', { timeLimitSec: o.timeLimitSec, runTag: tag })
  const milpMs = now() - tm
  const strictOk = strict.status === 'OPTIMAL' || strict.status === 'FEASIBLE'
  const useDiag = !strictOk && !!diagnostic && (diagnostic.status === 'OPTIMAL' || diagnostic.status === 'FEASIBLE')
  const run = useDiag ? diagnostic! : strict
  const kind: 'strict' | 'diagnostic' = useDiag ? 'diagnostic' : 'strict'
  const hasResult = run.status === 'OPTIMAL' || run.status === 'FEASIBLE'
  const evalH = problem.horizonDays
  let verification: VerificationReport | null = null
  let metrics: Metrics | null = null
  if (hasResult) {
    verification = verifyPlan(
      state,
      cands,
      run.selection,
      mode,
      {
        strict: kind === 'strict' && !problem.robust.length,
        negativeShortfallMinor: run.values.n !== null ? Math.round(run.values.n * 100) : undefined,
        reserveGapMinor: run.values.g !== null && !problem.robust.length ? Math.round(run.values.g * 100) : undefined,
        costMinor: run.values.cost !== null ? Math.round(run.values.cost * 100) : undefined,
        toleranceMinor: problem.links.length ? 200 : 1,
      },
      evalH,
    )
    metrics = metricsOf(verification.eval)
  }
  const primary = { kind, status: run.status, targetMet: run.targetMet, partial: run.partial, label: primaryLabel(kind, run.status, run.targetMet), codes: run.selectedCodes, selection: run.selection, metrics }
  const to = now()
  const oracle: OracleReport = o.skipExtras ? { applicable: false, reason: 'skipped', combinations: 0, rows: [], bestStrict: null, bestDiagnostic: null, ms: 0 } : runOracle(state, cands, mode, objective.kind, { maxCombos: o.oracleMax ?? 4096, horizonDays: evalH, valueTargetMinor: objective.valueTargetMinor })
  const oracleMs = now() - to
  let oracleAgrees: boolean | null = null
  if (oracle.applicable && !problem.robust.length && !o.inject) {
    if (strict.status === 'INFEASIBLE' && oracle.bestStrict !== null) oracleAgrees = false
    else if (hasResult) {
      const best = kind === 'strict' ? oracle.bestStrict : oracle.bestDiagnostic
      oracleAgrees = !!best && best.codes.join('+') === run.selectedCodes.join('+') && (strict.status !== 'INFEASIBLE' || oracle.bestStrict === null)
    }
  }
  const tb = now()
  const beam: BeamReport = o.skipExtras ? { engine: 'Beam search (D3 benchmark, width 8, depth 4)', status: 'HEURISTIC', best: null, evaluated: 0, ms: 0, note: 'skipped' } : runBeam(state, cands, mode, objective.kind, evalH)
  const beamMs = now() - tb
  const beamMatchesMilp = beam.best && hasResult ? beam.best.codes.join('+') === run.selectedCodes.join('+') : null
  // N07 Autonomous counterfactual worlds.
  const ta = now()
  const alternatives: Alternative[] = []
  const base = evaluatePlan(state, cands, [], mode, evalH)
  alternatives.push({ id: 'baseline', label: 'Baseline (no action)', kind: 'baseline', status: 'EVALUATED', targetMet: base.low >= state.policy.reserveMinor, codes: [], selection: [], metrics: metricsOf(base), conditional: false, note: 'Canonical snapshot as recorded. Hypothetical worlds never mutate it.' })
  if (hasResult && metrics) alternatives.push({ id: 'primary', label: kind === 'strict' ? 'Primary plan (strict optimum)' : 'Primary plan (diagnostic best — target unmet)', kind: 'primary', status: run.status, targetMet: run.targetMet, codes: run.selectedCodes, selection: run.selection, metrics, conditional: true, note: run.proof })
  if (!o.skipExtras && hasResult) {
    const actVars = problem.vars.filter((v) => v.action)
    const selVars = actVars.filter((v) => run.selection.some((s) => s.candidateId === v.candidateId && s.optionKey === v.optionKey))
    if (actVars.length) {
      const cut = `nogood: ${lin([...selVars.map((v) => [1, v.name] as [number, string]), ...actVars.filter((v) => !selVars.includes(v)).map((v) => [-1, v.name] as [number, string])])} <= ${selVars.length - 1}`
      const p2 = { ...problem, extraRows: [...problem.extraRows, cut] }
      let r2 = solveLex(solver, p2, kind, { timeLimitSec: o.timeLimitSec, runTag: 'ALT-' })
      if (r2.status === 'INFEASIBLE' && kind === 'strict') r2 = solveLex(solver, p2, 'diagnostic', { timeLimitSec: o.timeLimitSec, runTag: 'ALT-' })
      if (r2.status === 'OPTIMAL') {
        const e2 = evaluatePlan(state, cands, r2.selection, mode, evalH)
        alternatives.push({ id: 'next_best', label: 'Next-best distinct plan', kind: 'next_best', status: r2.status, targetMet: r2.mode === 'strict' ? true : r2.targetMet, codes: r2.selectedCodes, selection: r2.selection, metrics: metricsOf(e2), conditional: true, note: 'Same lexicographic objective with a no-good cut that excludes the primary selection.' })
      }
    }
    if (kind === 'diagnostic') {
      const r3 = solveLex(solver, problem, 'nonneg', { timeLimitSec: o.timeLimitSec, runTag: 'NN-' })
      if (r3.status === 'OPTIMAL') {
        const e3 = evaluatePlan(state, cands, r3.selection, mode, evalH)
        alternatives.push({ id: 'nonneg', label: 'Lowest-cost plan that avoids negative cash', kind: 'nonneg_min_cost', status: r3.status, targetMet: e3.low >= state.policy.reserveMinor, codes: r3.selectedCodes, selection: r3.selection, metrics: metricsOf(e3), conditional: true, note: 'Strict non-negativity C(t) ≥ 0 instead of the reserve, at minimum economic cost. Reserve still unmet.' })
      }
    }
  }
  const disabled = state.facilities.filter((f) => !f.enabled && f.verified && (f.status === 'committed' || f.status === 'received'))
  if (!o.skipExtras && disabled.length && state.policy.allowFinancing && !o.inject) {
    const st2: BusinessState = { ...state, facilities: state.facilities.map((f) => (disabled.includes(f) ? { ...f, enabled: true } : f)) }
    const d2 = discoverInterventions(st2, mode, { includeGrowth: objective.includeGrowth, evalEnd }).candidates.filter(relevant)
    const p2 = buildProblem(st2, d2, [], { mode, objective: objective.kind, horizonDays: horizon, valueTargetMinor: objective.valueTargetMinor })
    let r = solveLex(solver, p2, 'strict', { timeLimitSec: o.timeLimitSec, runTag: 'FIN-' })
    if (r.status === 'INFEASIBLE') r = solveLex(solver, p2, 'diagnostic', { timeLimitSec: o.timeLimitSec, runTag: 'FIN-' })
    if (r.status === 'OPTIMAL') {
      const e = evaluatePlan(st2, d2, r.selection, mode, Math.max(evalH, p2.horizonDays))
      alternatives.push({ id: 'with_financing', label: `With optional financing ${disabled.map((f) => f.id).join(', ')} (conditional)`, kind: 'with_financing', status: r.status, targetMet: r.mode === 'strict' ? true : r.targetMet, codes: r.selectedCodes, selection: r.selection, metrics: metricsOf(e), conditional: true, note: `Requires explicitly enabling ${disabled.map((f) => `${f.id} (${f.label})`).join(', ')}. Financing is not revenue; repayment and cost included.`, requiresEnabling: disabled.map((f) => f.id) })
    }
  }
  if (!o.skipExtras && !robustIds.length && hasResult && objective.kind === 'reserve_protection' && !o.inject) {
    const pr = buildProblem(state, cands, [], { mode, objective: objective.kind, horizonDays: horizon, robust: robustSet(state, ['late14']) })
    let r = solveLex(solver, pr, 'strict', { timeLimitSec: o.timeLimitSec, runTag: 'ROB-' })
    if (r.status === 'INFEASIBLE') r = solveLex(solver, pr, 'diagnostic', { timeLimitSec: o.timeLimitSec, runTag: 'ROB-' })
    if (r.status === 'OPTIMAL') {
      const e = evaluatePlan(state, cands, r.selection, mode, evalH)
      alternatives.push({ id: 'robust', label: 'Robust plan (base + receivables 14 days late)', kind: 'robust', status: r.status, targetMet: r.mode === 'strict' ? true : r.targetMet, codes: r.selectedCodes, selection: r.selection, metrics: metricsOf(e), conditional: true, note: 'One MILP with constraints for the base case and the stress scenario simultaneously (worst-case n, g). No guarantee outside the modeled uncertainty set.' })
    }
  }
  let stress: CoreRun['stress'] = null
  let mc: MonteCarloResult | null = null
  if (!o.skipExtras && hasResult && evalH <= state.business.horizonDays) {
    stress = stressTest(state, cands, run.selection, mode)
    mc = monteCarlo(state, cands, run.selection, mode, 300)
    const worst = stress.rows.reduce((a, b) => (b.planLow < a.planLow ? b : a), stress.rows[0])
    if (worst && metrics) alternatives.push({ id: 'stress', label: `Conservative stress: ${worst.label}`, kind: 'stress', status: 'EVALUATED', targetMet: worst.planTargetMet, codes: run.selectedCodes, selection: run.selection, metrics: { ...metrics, low: worst.planLow, firstBreachDay: worst.planBreachDay, reserveGap: Math.max(0, state.policy.reserveMinor - worst.planLow), negativeShortfall: Math.max(0, -worst.planLow) }, conditional: true, note: worst.description })
  }
  const altMs = now() - ta
  const f = (m: Minor | null | undefined) => fmtMoney(m ?? null)
  const explanation: string[] = [...objective.rationale]
  if (strict.status === 'INFEASIBLE') explanation.push(`Strict target infeasible: no eligible combination keeps cash ≥ ${f(state.policy.reserveMinor)} on every day (proved by HiGHS${oracleAgrees ? ', confirmed by exhaustive enumeration' : ''}).`)
  if (strict.status === 'UNKNOWN' || strict.status === 'TIME_LIMIT') explanation.push(`Strict solve ${strict.status}: no claim of optimality or infeasibility.`)
  if (hasResult && metrics) {
    explanation.push(`${kind === 'strict' ? 'Optimal plan' : 'Best diagnostic plan'}: ${run.selectedCodes.join(' + ') || 'no action'} → low ${f(metrics.low)} on D${metrics.lowDay}, economic cost ${f(metrics.costMinor)}.`)
    if (kind === 'diagnostic' && metrics.reserveGap > 0) explanation.push(`Remaining reserve gap ${f(metrics.reserveGap)}. Target unmet — this is not a mission success.`)
  }
  for (const c of discovery.candidates.filter((c) => c.eligibility !== 'eligible')) explanation.push(`${c.code} excluded (${c.eligibility}): ${c.reasons.join(' ')}`)
  const snapshotHash = o.snapshotHash ?? hashOf(state)
  return {
    runId: `CORE-${state.business.code}-v${o.snapshotVersion ?? 0}-${snapshotHash.slice(0, 8)}`,
    snapshotHash,
    snapshotVersion: o.snapshotVersion ?? 0,
    mode,
    detection,
    objective,
    constraints,
    discovery: { candidates: cands, exclusions: discovery.exclusions },
    problemSummary: { rows: problem.rowDays.length * (1 + problem.robust.length), vars: problem.vars.length, horizonDays: problem.horizonDays, robust: problem.robust.map((r) => r.label) },
    strict,
    diagnostic,
    primary,
    verification,
    oracle,
    oracleAgrees,
    beam,
    beamMatchesMilp,
    alternatives,
    stress,
    monteCarlo: mc,
    explanation,
    timings: { totalMs: now() - t0, milpMs, oracleMs, beamMs, altMs },
    engine: { name: baseSolver.name, version: baseSolver.version },
  }
}
