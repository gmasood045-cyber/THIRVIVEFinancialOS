// Beam-search benchmark retained from Design 3 (width 8, depth 4). Heuristic only: it never claims optimality
// or infeasibility; it is reported next to the formal MILP result for comparison.
import type { Candidate } from '../discovery.ts'
import type { BusinessState, PathMode } from '../types.ts'
import type { ObjectiveKind } from './milp.ts'
import { cmpKey, feasibleCombo, lexKey, type OracleRow } from './oracle.ts'
import { evaluatePlan, type Selection } from './verify.ts'

export interface BeamReport {
  engine: 'Beam search (D3 benchmark, width 8, depth 4)'
  status: 'HEURISTIC'
  best: OracleRow | null
  evaluated: number
  ms: number
  note: string
}

export function runBeam(state: BusinessState, candidates: Candidate[], mode: PathMode, objective: ObjectiveKind, horizonDays?: number, width = 8, depth = 4): BeamReport {
  const t0 = Date.now()
  const elig = candidates.filter((c) => c.eligibility === 'eligible' && c.options.every((o) => !o.continuous))
  const reserve = state.policy.reserveMinor
  const seen = new Set<string>()
  let evaluated = 0
  const score = (sel: Selection[]): OracleRow => {
    evaluated++
    const ev = evaluatePlan(state, candidates, sel, mode, horizonDays)
    const { path: _p, ...rest } = ev
    return { codes: ev.codes, selection: sel, eval: rest, reserveFeasible: ev.low >= reserve, nonnegFeasible: ev.low >= 0 }
  }
  const key = (r: OracleRow) => (r.reserveFeasible ? [0, ...lexKey(r, 'strict', objective)] : [1, ...lexKey(r, 'diagnostic', objective)])
  let beam: OracleRow[] = [score([])]
  let best = beam[0]
  for (let d = 0; d < depth; d++) {
    const next: OracleRow[] = []
    for (const b of beam)
      for (const c of elig) {
        if (b.selection.some((s) => s.candidateId === c.id)) continue
        for (const op of c.options) {
          const sel = [...b.selection, { candidateId: c.id, optionKey: op.key }]
          const sig = sel.map((s) => `${s.candidateId}:${s.optionKey}`).sort().join('|')
          if (seen.has(sig) || !feasibleCombo(elig, sel, state.policy)) continue
          seen.add(sig)
          next.push(score(sel))
        }
      }
    if (!next.length) break
    next.sort((a, b) => cmpKey(key(a), key(b)))
    beam = next.slice(0, width)
    if (cmpKey(key(beam[0]), key(best)) < 0) best = beam[0]
  }
  return { engine: 'Beam search (D3 benchmark, width 8, depth 4)', status: 'HEURISTIC', best, evaluated, ms: Date.now() - t0, note: 'Incomplete heuristic search — no optimality or infeasibility claim.' }
}
