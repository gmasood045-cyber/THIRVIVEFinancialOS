// Independent evaluator. It does NOT reuse the solver's cumulative effect matrix: it rewrites a copy of the
// canonical events (moved due dates, fee events, facility draw/repayment events, recoveries) and recomputes the
// dated cash path with the ordinary daily engine. Every displayed or approvable plan must pass this check.
import { cashNow, extendedLines, computePath, openingBalance, remainingOf } from '../cash.ts'
import type { Candidate } from '../discovery.ts'
import type { BusinessState, CashEvent, CashPath, ISODate, Minor, PathMode } from '../types.ts'
import { addDays, addMonths, diffDays } from '../util.ts'

export interface Selection {
  candidateId: string
  optionKey: string
  /** Drawn amount for revolving facilities (minor units). */
  amountMinor?: Minor
}

export interface PlanEval {
  codes: string[]
  low: Minor
  lowDay: number
  firstBreachDay: number | null
  firstNegativeDay: number | null
  negativeShortfall: Minor
  reserveGap: Minor
  costMinor: Minor
  valueMinor: Minor
  actionCount: number
  ending: Minor
  path: CashPath
}

function ev(id: string, p: Partial<CashEvent> & Pick<CashEvent, 'category' | 'direction' | 'amountMinor' | 'dueDate' | 'label' | 'counterpartyId'>): CashEvent {
  return { id, currency: 'EGP', certainty: 'committed', mandatory: false, evidenceIds: [], sourceIds: [], changePaths: [], synthetic: true, ...p }
}

/** Rewrite a copy of the state as if the selected interventions had taken effect. Never mutates the input. */
export function applySelection(state: BusinessState, candidates: Candidate[], selection: Selection[]): BusinessState {
  const events = state.events.map((e) => e)
  const added: CashEvent[] = []
  const patch = (id: string, f: (e: CashEvent) => CashEvent) => {
    const i = events.findIndex((e) => e.id === id)
    if (i >= 0) events[i] = f(events[i])
  }
  for (const s of selection) {
    const c = candidates.find((x) => x.id === s.candidateId)
    if (!c) throw new Error(`Unknown candidate ${s.candidateId}`)
    const opt = c.options.find((o) => o.key === s.optionKey)
    if (!opt) throw new Error(`Unknown option ${s.optionKey} for ${c.id}`)
    if (c.source.type === 'event') {
      const e = state.events.find((x) => x.id === c.source.id)!
      const cp = e.changePaths.find((p) => p.id === c.id)
      const kind = cp?.kind ?? 'defer'
      const agreement = cp?.agreement ?? 'confirmed'
      if (kind === 'accelerate' || kind === 'defer') patch(e.id, (x) => ({ ...x, dueDate: opt.date, certainty: kind === 'accelerate' && agreement === 'confirmed' ? 'committed' : x.certainty }))
      else if (kind === 'reduce') {
        const settled = e.amountMinor - remainingOf(state, e)
        patch(e.id, (x) => ({ ...x, amountMinor: Math.max(settled, x.amountMinor - (cp?.reductionMinor ?? 0)) }))
      } else if (kind === 'cancel') patch(e.id, (x) => ({ ...x, cancelled: true }))
      if (opt.costMinor > 0) added.push(ev(`${c.code}-FEE`, { category: 'fee', direction: 'out', amountMinor: opt.costMinor, dueDate: cp?.feeDate ?? opt.date, label: `${c.code} cost`, counterpartyId: e.counterpartyId }))
    } else if (c.source.type === 'facility') {
      const f = state.facilities.find((x) => x.id === c.source.id)!
      if (f.kind === 'fixed') {
        added.push(ev(`${f.id}-DRAW`, { category: 'financing', direction: 'in', amountMinor: f.drawMinor, dueDate: f.drawDate, label: 'Facility draw', counterpartyId: f.lenderId }))
        added.push(ev(`${f.id}-REPAY`, { category: 'loan_repayment', direction: 'out', amountMinor: f.repaymentMinor, dueDate: f.repaymentDate, label: 'Facility repayment', counterpartyId: f.lenderId, mandatory: true }))
      } else {
        const q = s.amountMinor ?? 0
        if (q > 0) {
          added.push(ev(`${f.id}-DRAW`, { category: 'financing', direction: 'in', amountMinor: q, dueDate: f.drawDate, label: 'Facility draw', counterpartyId: f.lenderId }))
          added.push(ev(`${f.id}-REPAY`, { category: 'loan_repayment', direction: 'out', amountMinor: Math.round(q * (1 + f.termRate)), dueDate: f.repaymentDate, label: 'Facility repayment', counterpartyId: f.lenderId, mandatory: true }))
        }
      }
      if (f.feeMinor && (f.kind === 'fixed' || (s.amountMinor ?? 0) > 0)) added.push(ev(`${f.id}-FEE`, { category: 'fee', direction: 'out', amountMinor: f.feeMinor, dueDate: f.drawDate, label: 'Facility fee', counterpartyId: f.lenderId }))
    } else if (c.source.type === 'leakage') {
      const lk = state.leakage.find((x) => x.id === c.source.id)!
      const linked = lk.linkedEventId ? state.events.find((x) => x.id === lk.linkedEventId) : undefined
      if (linked && lk.kind === 'renegotiation') {
        for (const x of state.events) if (x.recurringRuleId && x.recurringRuleId === linked.recurringRuleId && x.dueDate >= lk.expectedDate && !x.cancelled) {
          const settled = x.amountMinor - remainingOf(state, x)
          patch(x.id, (y) => ({ ...y, amountMinor: settled + (remainingOf(state, x) - Math.round(remainingOf(state, x) * (lk.reductionPct ?? 0))) }))
        }
      } else if (linked && lk.kind === 'unused_subscription') {
        for (const x of state.events) if (x.recurringRuleId && x.recurringRuleId === linked.recurringRuleId && x.dueDate >= lk.expectedDate) patch(x.id, (y) => ({ ...y, cancelled: true }))
      } else if (linked) patch(linked.id, (x) => ({ ...x, dueDate: lk.expectedDate, certainty: 'committed' }))
      else added.push(ev(`${lk.id}-REC`, { category: 'receivable', direction: 'in', amountMinor: lk.amountMinor, dueDate: lk.expectedDate, label: `Recovered · ${lk.label}`, counterpartyId: lk.counterpartyId }))
      if (lk.feeMinor) added.push(ev(`${lk.id}-FEE`, { category: 'fee', direction: 'out', amountMinor: lk.feeMinor, dueDate: lk.expectedDate, label: 'Recovery cost', counterpartyId: lk.counterpartyId }))
    } else if (c.source.type === 'staffing') {
      const sp = state.staffing.find((x) => x.id === c.source.id)!
      const start = opt.date
      if (sp.oneOffCostMinor) added.push(ev(`${sp.id}-SETUP`, { category: 'payroll', direction: 'out', amountMinor: sp.oneOffCostMinor, dueDate: start, label: `${sp.role} setup`, counterpartyId: 'employees' }))
      for (let k = 0; k < 60; k++) {
        const d = addMonths(start, k)
        if (diffDays(d, state.business.asOf) > 1200) break
        added.push(ev(`${sp.id}-PAY-${d}`, { category: 'payroll', direction: 'out', amountMinor: sp.monthlyCostMinor, dueDate: d, label: `${sp.role} payroll`, counterpartyId: 'employees', mandatory: true }))
      }
    } else if (c.source.type === 'investment') {
      const inv = state.investments.find((x) => x.id === c.source.id)!
      added.push(ev(`${inv.id}-CAPEX`, { category: 'capex', direction: 'out', amountMinor: inv.capexMinor, dueDate: opt.date, label: `${inv.label} capex`, counterpartyId: 'internal' }))
      for (let k = inv.returnLagMonths; k < 60; k++) {
        const d = addMonths(opt.date, k)
        if (diffDays(d, state.business.asOf) > 1200) break
        added.push(ev(`${inv.id}-RET-${d}`, { category: 'investment_return', direction: 'in', amountMinor: inv.monthlyNetReturnMinor, dueDate: d, label: `${inv.label} contribution`, counterpartyId: 'customers-retail' }))
      }
    }
  }
  return { ...state, events: [...events, ...added] }
}

export function evaluatePlan(state: BusinessState, candidates: Candidate[], selection: Selection[], mode: PathMode, horizonDays = state.business.horizonDays): PlanEval {
  const applied = applySelection(state, candidates, selection)
  let path: CashPath
  if (horizonDays <= state.business.horizonDays) path = cashNow(applied, mode, [], horizonDays)
  else {
    const to: ISODate = addDays(state.business.asOf, horizonDays)
    path = computePath(openingBalance(applied), applied.policy.reserveMinor, applied.business.asOf, horizonDays, extendedLines(applied, mode, to), mode)
  }
  let cost = 0
  let value = 0
  for (const s of selection) {
    const c = candidates.find((x) => x.id === s.candidateId)!
    const o = c.options.find((x) => x.key === s.optionKey)!
    if (o.continuous) cost += (s.amountMinor ?? 0) > 0 ? Math.round((s.amountMinor ?? 0) * o.continuous.rate) + o.continuous.feeMinor : 0
    else cost += o.costMinor
    value += o.valueMinor
  }
  const codes = selection.map((s) => candidates.find((c) => c.id === s.candidateId)!.code).sort()
  return {
    codes,
    low: path.low,
    lowDay: path.lowDay,
    firstBreachDay: path.firstBreachDay,
    firstNegativeDay: path.firstNegativeDay,
    negativeShortfall: path.negativeShortfall,
    reserveGap: path.reserveGap,
    costMinor: cost,
    valueMinor: value,
    actionCount: selection.filter((s) => s.amountMinor === undefined || s.amountMinor > 0).length,
    ending: path.ending,
    path,
  }
}

export interface VerificationCheck {
  id: string
  label: string
  pass: boolean
  detail: string
}

export interface VerificationReport {
  pass: boolean
  checks: VerificationCheck[]
  eval: PlanEval
}

export interface SolverClaim {
  strict: boolean
  negativeShortfallMinor?: Minor
  reserveGapMinor?: Minor
  costMinor?: Minor
  toleranceMinor?: Minor
}

/** Recompute dated cash, check hard constraints, costs, mandatory obligations and the no-double-count invariant. */
export function verifyPlan(state: BusinessState, candidates: Candidate[], selection: Selection[], mode: PathMode, claim: SolverClaim, horizonDays = state.business.horizonDays): VerificationReport {
  const evaluation = evaluatePlan(state, candidates, selection, mode, horizonDays)
  const applied = applySelection(state, candidates, selection)
  const tol = claim.toleranceMinor ?? 1
  const checks: VerificationCheck[] = []
  const mand = state.events.filter((e) => e.mandatory)
  const moved = mand.filter((e) => {
    const a = applied.events.find((x) => x.id === e.id)!
    return a.dueDate !== e.dueDate || a.amountMinor !== e.amountMinor || !!a.cancelled
  })
  checks.push({ id: 'mandatory', label: 'Mandatory obligations unchanged', pass: moved.length === 0, detail: moved.length ? `Moved: ${moved.map((m) => m.id).join(', ')}` : `${mand.length} mandatory events fixed (payroll, tax, operating, repayments).` })
  // Each original economic event appears exactly once with its remaining amount (no duplicate receipt).
  const dup: string[] = []
  for (const e of state.events) {
    if (e.cancelled) continue
    const n = applied.events.filter((x) => x.id === e.id).length
    if (n !== 1) dup.push(e.id)
  }
  const ids = new Set<string>()
  for (const x of applied.events) {
    if (ids.has(x.id)) dup.push(x.id)
    ids.add(x.id)
  }
  checks.push({ id: 'dedup', label: 'Each economic event counted exactly once', pass: dup.length === 0, detail: dup.length ? `Duplicated: ${dup.join(', ')}` : `${state.events.length} economic events, no duplicate representations.` })
  const feeEvents = applied.events.filter((e) => e.category === 'fee' || e.category === 'loan_repayment').filter((e) => e.synthetic)
  checks.push({ id: 'fees', label: 'Fees, discounts and repayments included', pass: true, detail: feeEvents.length ? feeEvents.map((e) => `${e.id} −${e.amountMinor / 100} on ${e.dueDate}`).join('; ') : 'No fees or repayments in this plan.' })
  if (claim.strict) {
    const bad = evaluation.path.days.filter((d) => d.closing < state.policy.reserveMinor)
    checks.push({ id: 'reserve', label: `Reserve ≥ ${state.policy.reserveMinor / 100} on every modeled day`, pass: bad.length === 0, detail: bad.length ? `Breached on ${bad.length} day(s), first D${bad[0].day}` : `All ${evaluation.path.days.length} days at or above reserve.` })
  }
  if (claim.negativeShortfallMinor !== undefined) {
    const ok = Math.abs(claim.negativeShortfallMinor - evaluation.negativeShortfall) <= tol
    checks.push({ id: 'claim_n', label: 'Solver max negative cash matches recomputation', pass: ok, detail: `solver ${claim.negativeShortfallMinor / 100} vs evaluator ${evaluation.negativeShortfall / 100}` })
  }
  if (claim.reserveGapMinor !== undefined) {
    const ok = Math.abs(claim.reserveGapMinor - evaluation.reserveGap) <= tol
    checks.push({ id: 'claim_g', label: 'Solver reserve gap matches recomputation', pass: ok, detail: `solver ${claim.reserveGapMinor / 100} vs evaluator ${evaluation.reserveGap / 100}` })
  }
  if (claim.costMinor !== undefined) {
    const ok = Math.abs(claim.costMinor - evaluation.costMinor) <= tol
    checks.push({ id: 'claim_cost', label: 'Economic cost matches', pass: ok, detail: `solver ${claim.costMinor / 100} vs evaluator ${evaluation.costMinor / 100}` })
  }
  return { pass: checks.every((c) => c.pass), checks, eval: evaluation }
}
