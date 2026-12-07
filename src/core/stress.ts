// N08 Stress Testing and Robust Optimization. Deterministic shocks, seeded Monte Carlo of a fixed plan, and
// robust scenario sets for the MILP. Distributions are disclosed assumptions, not calibrated statistics.
import { baseLines, computePath, openingBalance } from './cash.ts'
import type { Candidate } from './discovery.ts'
import type { RobustScenario } from './solver/milp.ts'
import { applySelection, type Selection } from './solver/verify.ts'
import type { BusinessState, CashLine, Minor, PathMode } from './types.ts'
import { addDays, diffDays, hashSeed, mulberry32, normal, percentile } from './util.ts'

export interface StressCase {
  id: string
  label: string
  description: string
  transform: (l: CashLine) => CashLine | null
}

const delay = (l: CashLine, days: number, asOf: string): CashLine => ({ ...l, date: addDays(l.date, days), day: diffDays(addDays(l.date, days), asOf) })

export function stressCases(state: BusinessState): StressCase[] {
  const asOf = state.business.asOf
  const inflows = baseLines(state, 'expected').filter((l) => l.amountMinor > 0 && l.state !== 'actual')
  const byCp = new Map<string, number>()
  for (const l of inflows) byCp.set(l.counterpartyId, (byCp.get(l.counterpartyId) ?? 0) + l.amountMinor)
  const largest = [...byCp.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const lname = state.counterparties.find((c) => c.id === largest)?.name ?? largest
  return [
    { id: 'late14', label: 'Receivables 14 days late', description: 'Every non-actual inflow arrives 14 days later.', transform: (l) => (l.amountMinor > 0 && l.state !== 'actual' ? delay(l, 14, asOf) : l) },
    { id: 'largest', label: `Largest payer misses (${lname ?? 'n/a'})`, description: 'The largest inflow counterparty pays nothing in the horizon.', transform: (l) => (l.amountMinor > 0 && l.state !== 'actual' && l.counterpartyId === largest ? null : l) },
    { id: 'cost10', label: 'Costs +10%', description: 'Every outflow is 10% larger.', transform: (l) => (l.amountMinor < 0 ? { ...l, amountMinor: Math.round(l.amountMinor * 1.1) } : l) },
    { id: 'decline30', label: 'Revenue −30%', description: 'Every non-actual inflow is 30% smaller.', transform: (l) => (l.amountMinor > 0 && l.state !== 'actual' && l.origin !== 'draw' ? { ...l, amountMinor: Math.round(l.amountMinor * 0.7) } : l) },
  ]
}

export function robustSet(state: BusinessState, ids: string[]): RobustScenario[] {
  return stressCases(state).filter((c) => ids.includes(c.id)).map((c) => ({ id: c.id, label: c.label, transform: c.transform }))
}

export interface StressRow {
  id: string
  label: string
  description: string
  baselineLow: Minor
  planLow: Minor
  planBreachDay: number | null
  planTargetMet: boolean
}

function pathOf(state: BusinessState, mode: PathMode, t?: (l: CashLine) => CashLine | null) {
  const lines = baseLines(state, mode)
    .map((l) => (t ? t(l) : l))
    .filter((l): l is CashLine => !!l)
  return computePath(openingBalance(state), state.policy.reserveMinor, state.business.asOf, state.business.horizonDays, lines, mode)
}

export function stressTest(state: BusinessState, candidates: Candidate[], selection: Selection[], mode: PathMode): { rows: StressRow[]; failures: StressRow[] } {
  const applied = applySelection(state, candidates, selection)
  const rows = stressCases(state).map((c) => {
    const b = pathOf(state, mode, c.transform)
    const p = pathOf(applied, mode, c.transform)
    return { id: c.id, label: c.label, description: c.description, baselineLow: b.low, planLow: p.low, planBreachDay: p.firstBreachDay, planTargetMet: p.low >= state.policy.reserveMinor }
  })
  const failures = selection.map((s) => {
    const rest = selection.filter((x) => x !== s)
    const p = pathOf(applySelection(state, candidates, rest), mode)
    const code = candidates.find((c) => c.id === s.candidateId)?.code ?? s.candidateId
    return { id: `fail-${code}`, label: `${code} fails`, description: `Plan without ${code} (counterparty declines or action not executed).`, baselineLow: pathOf(state, mode).low, planLow: p.low, planBreachDay: p.firstBreachDay, planTargetMet: p.low >= state.policy.reserveMinor }
  })
  return { rows, failures }
}

export interface MonteCarloResult {
  sims: number
  seed: number
  p5: Minor
  p50: Minor
  p95: Minor
  pBreach: number
  pNegative: number
  assumptions: string[]
}

/** Seeded Monte Carlo of a FIXED plan: receipt delays and success rates by evidence tier (assumed distributions). */
export function monteCarlo(state: BusinessState, candidates: Candidate[], selection: Selection[], mode: PathMode, sims = 400, seed = 20270104): MonteCarloResult {
  const applied = applySelection(state, candidates, selection)
  const lines = baseLines(applied, mode)
  const asOf = state.business.asOf
  const conditionalIds = new Set(selection.map((s) => candidates.find((c) => c.id === s.candidateId)?.targetEventId).filter(Boolean) as string[])
  const lows: number[] = []
  let breach = 0
  let neg = 0
  for (let k = 0; k < sims; k++) {
    const rng = mulberry32(hashSeed(String(k), seed))
    const ls: CashLine[] = []
    for (const l of lines) {
      if (l.amountMinor > 0 && l.state !== 'actual' && l.origin !== 'draw') {
        const cond = l.eventId && conditionalIds.has(l.eventId)
        const success = cond ? 0.85 : l.state === 'committed' ? 0.98 : 0.8
        if (rng() > success) {
          ls.push(delay(l, Math.round(7 + Math.abs(normal(rng)) * 10), asOf))
          continue
        }
        const jitter = Math.max(0, Math.round(normal(rng) * (l.state === 'committed' ? 1.5 : 4)))
        ls.push(jitter ? delay(l, jitter, asOf) : l)
      } else if (l.amountMinor < 0) ls.push({ ...l, amountMinor: Math.round(l.amountMinor * (1 + Math.max(-0.02, 0.03 * normal(rng)))) })
      else ls.push(l)
    }
    const p = computePath(openingBalance(applied), state.policy.reserveMinor, asOf, state.business.horizonDays, ls, mode)
    lows.push(p.low)
    if (p.low < state.policy.reserveMinor) breach++
    if (p.low < 0) neg++
  }
  lows.sort((a, b) => a - b)
  return {
    sims,
    seed,
    p5: Math.round(percentile(lows, 0.05)),
    p50: Math.round(percentile(lows, 0.5)),
    p95: Math.round(percentile(lows, 0.95)),
    pBreach: breach / sims,
    pNegative: neg / sims,
    assumptions: ['Committed inflows: 98% on time (±1.5 d), else 7–25 d late', 'Expected inflows: 80% on time (±4 d)', 'Plan-dependent (conditional) inflows: 85% success', 'Outflows: +3% σ cost noise', `Seed ${seed}; ${sims} simulations; not calibrated to history`],
  }
}
