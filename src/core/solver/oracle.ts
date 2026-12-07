// Independent small-problem oracle: exhaustive enumeration of every eligible combination, each scored with the
// independent evaluator (verify.ts). Used to cross-check HiGHS on small models; never the production solver.
import type { Candidate } from '../discovery.ts'
import type { BusinessState, PathMode, Policy } from '../types.ts'
import type { ObjectiveKind } from './milp.ts'
import { evaluatePlan, type PlanEval, type Selection } from './verify.ts'

export interface OracleRow {
  codes: string[]
  selection: Selection[]
  eval: Omit<PlanEval, 'path'>
  reserveFeasible: boolean
  nonnegFeasible: boolean
}

export interface OracleReport {
  applicable: boolean
  reason?: string
  combinations: number
  rows: OracleRow[]
  bestStrict: OracleRow | null
  bestDiagnostic: OracleRow | null
  ms: number
}

type Key = (number | string)[]
export function lexKey(r: OracleRow, mode: 'strict' | 'diagnostic', objective: ObjectiveKind): Key {
  const ids = r.codes.join('')
  const e = r.eval
  if (mode === 'diagnostic') return objective === 'reserve_protection' ? [e.negativeShortfall, e.reserveGap, e.costMinor, e.actionCount, ids] : [e.negativeShortfall, e.reserveGap, -e.valueMinor, e.costMinor, e.actionCount, ids]
  if (objective === 'max_value' || objective === 'growth_timing') return [-e.valueMinor, e.costMinor, e.actionCount, ids]
  if (objective === 'min_disruption_target') return [0, e.costMinor, e.actionCount, ids]
  return [e.costMinor, e.actionCount, ids]
}
export function cmpKey(a: Key, b: Key): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue
    return a[i] < b[i] ? -1 : 1
  }
  return 0
}

export function feasibleCombo(cands: Candidate[], sel: Selection[], policy: Policy): boolean {
  const ids = sel.map((s) => s.candidateId)
  for (const s of sel) {
    const c = cands.find((x) => x.id === s.candidateId)!
    if (c.conflictsWith.some((o) => ids.includes(o))) return false
  }
  if (policy.maxActionsPerPlan !== null && sel.length > policy.maxActionsPerPlan) return false
  const debt = sel.reduce((s, x) => s + (cands.find((c) => c.id === x.candidateId)!.debtMinor ?? 0), 0)
  if (policy.debtLimitMinor && debt > policy.debtLimitMinor) return false
  if (policy.effortCapacityHours !== null) {
    const eff = sel.reduce((s, x) => s + cands.find((c) => c.id === x.candidateId)!.effortHours, 0)
    if (eff > policy.effortCapacityHours + 1e-9) return false
  }
  return true
}

export function runOracle(state: BusinessState, candidates: Candidate[], mode: PathMode, objective: ObjectiveKind, o: { maxCombos?: number; horizonDays?: number; valueTargetMinor?: number | null } = {}): OracleReport {
  const t0 = Date.now()
  const elig = candidates.filter((c) => c.eligibility === 'eligible')
  if (elig.some((c) => c.options.some((op) => op.continuous))) return { applicable: false, reason: 'Continuous financing amounts cannot be enumerated exhaustively.', combinations: 0, rows: [], bestStrict: null, bestDiagnostic: null, ms: 0 }
  const total = elig.reduce((p, c) => p * (c.options.length + 1), 1)
  const cap = o.maxCombos ?? 4096
  if (total > cap) return { applicable: false, reason: `${total} combinations exceed the oracle limit of ${cap}.`, combinations: total, rows: [], bestStrict: null, bestDiagnostic: null, ms: 0 }
  const rows: OracleRow[] = []
  const reserve = state.policy.reserveMinor
  const rec = (i: number, sel: Selection[]) => {
    if (i === elig.length) {
      if (!feasibleCombo(elig, sel, state.policy)) return
      const ev = evaluatePlan(state, candidates, sel, mode, o.horizonDays)
      const { path: _p, ...rest } = ev
      const valueOk = objective !== 'min_disruption_target' || !o.valueTargetMinor || ev.valueMinor >= o.valueTargetMinor
      rows.push({ codes: ev.codes, selection: [...sel], eval: rest, reserveFeasible: ev.low >= reserve && valueOk, nonnegFeasible: ev.low >= 0 })
      return
    }
    rec(i + 1, sel)
    for (const op of elig[i].options) rec(i + 1, [...sel, { candidateId: elig[i].id, optionKey: op.key }])
  }
  rec(0, [])
  rows.sort((a, b) => (a.codes.length - b.codes.length) || (a.codes.join('+') < b.codes.join('+') ? -1 : 1))
  const best = (rs: OracleRow[], m: 'strict' | 'diagnostic') => rs.reduce<OracleRow | null>((b, r) => (!b || cmpKey(lexKey(r, m, objective), lexKey(b, m, objective)) < 0 ? r : b), null)
  return { applicable: true, combinations: rows.length, rows, bestStrict: best(rows.filter((r) => r.reserveFeasible), 'strict'), bestDiagnostic: best(rows, 'diagnostic'), ms: Date.now() - t0 }
}
