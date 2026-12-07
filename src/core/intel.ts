// N01 Business State Intelligence · N02 Adaptive Objective · N03 Constraint Library · Data Health · Why ·
// Change Intelligence · N06 Business Decision Graph (Financial Chain Reaction). All derived from one canonical state.
import { balanceOn, baseLines, cashNow, counts, effectiveDate, remainingOf } from './cash.ts'
import type { ObjectiveKind } from './solver/milp.ts'
import type { BusinessState, CashLine, CashPath, ISODate, Minor, MissionId, PathMode } from './types.ts'
import { addDays, diffDays, fmtMoney, weekOfDay } from './util.ts'

export type Level = 'critical' | 'pressure' | 'watch' | 'healthy'

export interface PathSummary {
  low: Minor
  lowDay: number
  firstBreachDay: number | null
  firstNegativeDay: number | null
  reserveGap: Minor
  negativeShortfall: Minor
  ending: Minor
}
const summary = (p: CashPath): PathSummary => ({ low: p.low, lowDay: p.lowDay, firstBreachDay: p.firstBreachDay, firstNegativeDay: p.firstNegativeDay, reserveGap: p.reserveGap, negativeShortfall: p.negativeShortfall, ending: p.ending })

export interface StateDetection {
  level: Level
  safety: PathSummary
  expected: PathSummary
  breachWeek: number | null
  phase: 'operational' | 'early_warning' | 'preparation' | null
  inflow13wMinor: Minor
  overdueArMinor: Minor
  leakageQualifiedMinor: Minor
  uncountedInflowMinor: Minor
  headroomRatio: number
  growthProposals: number
  unresolvedEvidence: number
  metrics: { label: string; value: string }[]
}

export function levelOf(low: Minor, reserve: Minor): Level {
  return low < 0 ? 'critical' : low < reserve ? 'pressure' : low < reserve * 1.5 ? 'watch' : 'healthy'
}

export function detectState(state: BusinessState): StateDetection {
  const s = cashNow(state, 'safety')
  const e = cashNow(state, 'expected')
  const reserve = state.policy.reserveMinor
  const asOf = state.business.asOf
  const inflow13w = e.lines.filter((l) => l.amountMinor > 0 && l.day >= 1 && l.day <= state.business.horizonDays).reduce((a, l) => a + l.amountMinor, 0)
  const overdue = state.events.filter((x) => x.direction === 'in' && !x.cancelled && x.dueDate <= asOf).reduce((a, x) => a + remainingOf(state, x), 0)
  const leak = state.leakage.filter((l) => l.status === 'qualified').reduce((a, l) => a + l.amountMinor, 0)
  const uncounted = state.events.filter((x) => x.direction === 'in' && !x.cancelled && !counts('in', effectiveDate(state, x).certainty, 'safety')).reduce((a, x) => a + remainingOf(state, x), 0)
  const unresolved = state.evidence.filter((v) => v.freshness !== 'current').length + state.sources.filter((r) => r.match === 'review').length
  const breachWeek = s.firstBreachDay ? weekOfDay(s.firstBreachDay) : null
  const level = levelOf(s.low, reserve)
  const f = (m: Minor) => fmtMoney(m)
  return {
    level,
    safety: summary(s),
    expected: summary(e),
    breachWeek,
    phase: breachWeek === null ? null : breachWeek <= 4 ? 'operational' : breachWeek <= 8 ? 'early_warning' : 'preparation',
    inflow13wMinor: inflow13w,
    overdueArMinor: overdue,
    leakageQualifiedMinor: leak,
    uncountedInflowMinor: uncounted,
    headroomRatio: reserve ? s.low / reserve : Infinity,
    growthProposals: state.staffing.filter((x) => x.status === 'proposed').length + state.investments.filter((x) => x.status === 'proposed').length,
    unresolvedEvidence: unresolved,
    metrics: [
      { label: 'Safety Path low', value: `${f(s.low)} on D${s.lowDay}` },
      { label: 'First reserve breach', value: s.firstBreachDay ? `D${s.firstBreachDay} · week ${breachWeek}` : 'None in 13 weeks' },
      { label: 'Reserve', value: f(reserve) },
      { label: 'Overdue receivables', value: f(overdue) },
      { label: 'Qualified revenue leakage', value: f(leak) },
      { label: 'Inflows not counted on Safety Path', value: f(uncounted) },
      { label: 'Unresolved evidence items', value: String(unresolved) },
    ],
  }
}

export type ObjectiveId = 'restore_liquidity' | 'close_reserve_gap' | 'growth_affordability' | 'optimize_costs' | 'improve_collections' | 'capital_efficiency' | 'maintain'

export interface ObjectiveSelection {
  id: ObjectiveId
  kind: ObjectiveKind
  title: string
  rationale: string[]
  secondary: ObjectiveId[]
  lexOrder: string[]
  hardConstraints: string[]
  targets: string[]
  questions: { id: string; question: string; why: string }[]
  provisional: boolean
  includeGrowth: boolean
  horizonDays: number
  valueTargetMinor: Minor | null
  policyVersion: string
  mission: MissionId
  successCondition: string
}

export const OBJECTIVE_TITLES: Record<ObjectiveId, string> = {
  restore_liquidity: 'Restore non-negative cash and reserve at minimum cost',
  close_reserve_gap: 'Close the reserve gap with the least disruption',
  growth_affordability: 'Test growth affordability within reserve and debt limits',
  optimize_costs: 'Reach the savings target with the least disruption',
  improve_collections: 'Recover owed and leaked revenue within team capacity',
  capital_efficiency: 'Evaluate capital efficiency of idle cash',
  maintain: 'Maintain cash above reserve',
}

/** Classify by measurable pressure — never an LLM guess — and pick the immediate objective (spec B01). */
export function selectObjective(state: BusinessState, det = detectState(state)): ObjectiveSelection {
  const p = state.policy
  const R = p.reserveMinor
  const applicable: ObjectiveId[] = []
  const why: string[] = []
  if (det.safety.low < 0) applicable.push('restore_liquidity')
  else if (det.safety.low < R) applicable.push('close_reserve_gap')
  if (p.growthIntent && det.growthProposals > 0) applicable.push('growth_affordability')
  if (p.strategicGoals.includes('reduce_costs') && p.savingsTargetMinor) applicable.push('optimize_costs')
  if (det.overdueArMinor + det.leakageQualifiedMinor >= Math.max(1, det.inflow13wMinor) * 0.05) applicable.push('improve_collections')
  if (det.safety.low > R * 3 && !applicable.length) applicable.push('capital_efficiency')
  if (!applicable.length) applicable.push('maintain')
  const id = applicable[0]
  const f = (m: Minor) => fmtMoney(m)
  if (id === 'restore_liquidity') why.push(`Safety Path falls to ${f(det.safety.low)} on D${det.safety.lowDay} (week ${weekOfDay(det.safety.lowDay)}): projected cash is negative.`, 'Mandatory obligations (payroll, tax, operating) stay fixed; liquidity targets are restored at minimum economic cost.')
  if (id === 'close_reserve_gap') why.push(`Cash stays positive but dips ${f(det.safety.reserveGap)} below the ${f(R)} reserve on D${det.safety.lowDay}.`)
  if (id === 'growth_affordability') why.push(`Growth intention is confirmed in policy ${p.version} and ${det.growthProposals} proposal(s) exist; affordability is tested on the Safety Path within debt limit ${f(p.debtLimitMinor)}.`)
  if (id === 'optimize_costs') why.push(`Confirmed goal "reduce costs" with savings target ${f(p.savingsTargetMinor ?? 0)}; cash is not under pressure (low ${f(det.safety.low)}).`)
  if (id === 'improve_collections') why.push(`Cash is stable (low ${f(det.safety.low)}) while ${f(det.overdueArMinor)} is overdue and ${f(det.leakageQualifiedMinor)} of leakage is qualified.`)
  if (id === 'capital_efficiency') why.push(`Safety low ${f(det.safety.low)} is above 3× reserve; idle cash may be put to work within policy.`)
  if (id === 'maintain') why.push('No pressure, growth intent or recoverable leakage detected.')
  const questions: ObjectiveSelection['questions'] = []
  if (p.reserveSource === 'default') questions.push({ id: 'reserve', question: `Confirm your minimum cash reserve (suggested default ${f(R)}).`, why: 'The reserve is a hard target in strict optimization; a default must not silently drive decisions.' })
  if (id === 'growth_affordability' && det.safety.low < R * 1.2) questions.push({ id: 'growth_tradeoff', question: 'Should growth timing yield to reserve safety if both cannot be met?', why: 'Strategic trade-off that THIRVIVE will not decide on your behalf.' })
  const kind: ObjectiveKind = id === 'growth_affordability' ? 'growth_timing' : id === 'optimize_costs' ? 'min_disruption_target' : id === 'improve_collections' ? 'max_value' : 'reserve_protection'
  const horizon = id === 'growth_affordability' ? (state.investments.some((i) => i.status === 'proposed') ? 730 : 365) : state.business.horizonDays
  const mission: MissionId =
    id === 'growth_affordability' ? (state.investments.some((i) => i.status === 'proposed') ? 'prepare_expansion' : 'afford_hire') : id === 'optimize_costs' ? 'optimize_expenses' : id === 'improve_collections' ? 'recover_revenue' : state.business.mission === 'survive_decline' ? 'survive_decline' : 'protect_cash'
  const lexOrder =
    kind === 'reserve_protection'
      ? ['strict: reserve on every dated row', 'min economic cost', 'min action count', 'stable-id tie-break', 'if infeasible → diagnostic: min max negative cash', 'min max reserve gap', 'min cost', 'min actions']
      : kind === 'max_value'
        ? ['strict: reserve on every dated row', 'effort capacity', 'max recovered value', 'min cost', 'min actions', 'stable-id tie-break']
        : kind === 'min_disruption_target'
          ? ['strict: reserve + savings ≥ target', 'min disruption', 'min cost', 'min actions', 'if target unreachable → max savings within reserve']
          : ['strict: reserve on every dated row over the growth horizon', 'debt limit', 'max growth value (earliest feasible starts)', 'min financing cost', 'min actions']
  return {
    id,
    kind,
    title: OBJECTIVE_TITLES[id],
    rationale: why,
    secondary: applicable.slice(1),
    lexOrder,
    hardConstraints: ['Mandatory obligations fixed (payroll, tax, contractual operating costs, repayments)', 'Only eligible, evidence-backed interventions', 'One option per intervention; conflicting interventions exclusive', `Debt ≤ ${f(p.debtLimitMinor)}${p.allowFinancing ? '' : ' (no new debt permitted)'}`],
    targets: [`Cash ≥ ${f(R)} reserve on every modeled day (strict)`, 'Cash ≥ 0 (non-negativity)', ...(kind === 'min_disruption_target' ? [`Savings ≥ ${f(p.savingsTargetMinor ?? 0)}`] : [])],
    questions,
    provisional: questions.some((q) => q.id === 'reserve') || det.unresolvedEvidence > 3,
    includeGrowth: id === 'growth_affordability',
    horizonDays: horizon,
    valueTargetMinor: kind === 'min_disruption_target' ? (p.savingsTargetMinor ?? null) : null,
    policyVersion: p.version,
    mission,
    successCondition:
      kind === 'reserve_protection'
        ? `Verified cash ≥ ${f(R)} on every day of the 13-week Safety Path`
        : kind === 'max_value'
          ? `Verified recovered cash ≥ ${f(p.recoveryTargetMinor ?? det.leakageQualifiedMinor)}`
          : kind === 'min_disruption_target'
            ? `Verified savings ≥ ${f(p.savingsTargetMinor ?? 0)} with reserve held`
            : 'Growth commitments approved only where the Safety Path stays above reserve',
  }
}

export interface ConstraintDef {
  id: string
  type: 'hard' | 'target' | 'policy' | 'structural'
  label: string
  formula: string
  source: string
  active: boolean
}

/** N03 Financial Constraint Library — every constraint the MILP may use, with its provenance. */
export function constraintLibrary(state: BusinessState, obj: ObjectiveSelection): ConstraintDef[] {
  const p = state.policy
  return [
    { id: 'reserve', type: 'target', label: 'Minimum reserve on every dated day', formula: 'C(t) ≥ R ∀t', source: `${p.reserveSource === 'confirmed' ? 'Confirmed' : 'Default'} policy ${p.version}`, active: true },
    { id: 'nonneg', type: 'target', label: 'Cash non-negativity', formula: 'C(t) ≥ 0 ∀t', source: 'Liquidity rule', active: true },
    { id: 'mandatory', type: 'hard', label: 'Mandatory obligations fixed', formula: 'no decision variable on payroll/tax/operating/repayments', source: 'Law & contracts', active: true },
    { id: 'eligibility', type: 'hard', label: 'Eligibility', formula: 'x(i) ≤ eligibility(i)', source: 'Evidence & agreements', active: true },
    { id: 'one_option', type: 'structural', label: 'One option per intervention', formula: 'Σₖ x(i,k) ≤ 1', source: 'Model structure', active: true },
    { id: 'conflict', type: 'hard', label: 'Mutually exclusive interventions', formula: 'x(i) + x(j) ≤ 1', source: 'Same economic event', active: true },
    { id: 'dependency', type: 'hard', label: 'Prerequisite dependencies', formula: 'x(i) ≤ x(j)', source: 'Action prerequisites', active: true },
    { id: 'debt', type: 'policy', label: 'Debt limit', formula: `Σ draws ≤ ${p.debtLimitMinor / 100}`, source: `Policy ${p.version}`, active: p.allowFinancing },
    { id: 'deferral', type: 'policy', label: 'Maximum supplier deferral', formula: `Δdays ≤ ${p.maxSupplierDeferralDays}`, source: `Policy ${p.version}`, active: true },
    { id: 'critical', type: 'policy', label: 'Critical suppliers protected', formula: 'x(defer critical) = 0', source: `Policy ${p.version}`, active: p.protectCriticalSuppliers },
    { id: 'effort', type: 'policy', label: 'Team effort capacity', formula: `Σ hours ≤ ${p.effortCapacityHours ?? '∞'}`, source: `Policy ${p.version}`, active: p.effortCapacityHours !== null },
    { id: 'max_actions', type: 'policy', label: 'Maximum actions per plan', formula: `Σ x ≤ ${p.maxActionsPerPlan ?? '∞'}`, source: `Policy ${p.version}`, active: p.maxActionsPerPlan !== null },
    { id: 'savings', type: 'target', label: 'Savings target', formula: `Σ savings ≥ ${(p.savingsTargetMinor ?? 0) / 100}`, source: 'Confirmed strategic goal', active: obj.kind === 'min_disruption_target' },
    { id: 'terminal', type: 'hard', label: 'Terminal obligations retained', formula: 'grid extends to the last dated fee/repayment', source: 'Spec B03', active: true },
    { id: 'robust', type: 'policy', label: 'Robust scenarios', formula: 'C(t,s) ≥ R ∀t, s∈S', source: p.robustScenarios.length ? `Policy: ${p.robustScenarios.join(', ')}` : 'Only when policy specifies', active: p.robustScenarios.length > 0 },
  ]
}

// ---------------------------------------------------------------- Data Health

export interface Finding {
  id: string
  kind: 'missing' | 'stale' | 'conflict' | 'estimated' | 'review' | 'uncounted'
  title: string
  detail: string
  impactMinor: Minor | null
  refs: string[]
  fix: string
}

export function dataHealth(state: BusinessState): { findings: Finding[]; score: { known: number; missing: number; stale: number; conflicting: number; estimated: number } } {
  const findings: Finding[] = []
  const asOf = state.business.asOf
  const end = addDays(asOf, state.business.horizonDays)
  const ev = (id: string) => state.evidence.find((e) => e.id === id)
  let known = 0
  let stale = 0
  let estimated = 0
  for (const e of state.events) {
    if (e.cancelled || remainingOf(state, e) <= 0) continue
    const st = e.evidenceIds.map(ev).some((x) => x && x.freshness !== 'current')
    if (st) {
      stale++
      findings.push({ id: `stale-${e.id}`, kind: 'stale', title: `${e.label} relies on stale evidence`, detail: `Its ${fmtMoney(e.amountMinor)} on ${e.dueDate} can move your projected low.`, impactMinor: e.amountMinor, refs: [e.id, ...e.evidenceIds], fix: 'Refresh evidence' })
    } else if (e.certainty !== 'committed') {
      estimated++
      if (e.direction === 'in') findings.push({ id: `unc-${e.id}`, kind: 'uncounted', title: `${e.label} is ${e.certainty}`, detail: e.certainty === 'expected' ? 'Counts on the Expected Path only. Confirming it moves it into the Safety Path.' : 'Not counted on either path until confirmed.', impactMinor: e.amountMinor, refs: [e.id], fix: 'Confirm with evidence' })
    } else known++
  }
  const inH = (cat: string) => state.events.some((e) => e.category === cat && e.dueDate > asOf && e.dueDate <= end) || state.recurring.some((r) => r.category === cat)
  let missing = 0
  if (!inH('tax')) {
    missing++
    findings.push({ id: 'missing-tax', kind: 'missing', title: 'Taxes not added', detail: 'Impact cannot be estimated until you add an amount and date. Your runway may look better than it is.', impactMinor: null, refs: [], fix: 'Add a tax payment' })
  }
  if (!inH('payroll')) {
    missing++
    findings.push({ id: 'missing-payroll', kind: 'missing', title: 'Payroll not added', detail: 'Unknown, not zero.', impactMinor: null, refs: [], fix: 'Add payroll' })
  }
  if (state.policy.reserveSource === 'default') findings.push({ id: 'reserve-default', kind: 'estimated', title: 'Reserve uses a default suggestion', detail: 'Strict plans treat the reserve as a target; confirm it.', impactMinor: state.policy.reserveMinor, refs: [state.policy.version], fix: 'Confirm reserve' })
  const review = state.sources.filter((s) => s.match === 'review')
  for (const s of review) findings.push({ id: `review-${s.id}`, kind: 'review', title: `Ambiguous source record ${s.id}`, detail: `${s.rule}. Held outside the cash path until resolved — never summed twice.`, impactMinor: typeof s.payload.amount_egp === 'number' ? Math.abs(Number(s.payload.amount_egp)) * 100 : null, refs: [s.id], fix: 'Resolve match' })
  const assumptions = state.recurring.filter((r) => r.assumption)
  if (assumptions.length) findings.push({ id: 'assumptions', kind: 'estimated', title: `${assumptions.length} planning assumptions beyond the 13-week horizon`, detail: assumptions.map((a) => a.label).join('; '), impactMinor: null, refs: assumptions.map((a) => a.id), fix: 'Confirm or edit assumptions' })
  const total = Math.max(1, known + stale + estimated + review.length + missing)
  findings.sort((a, b) => (b.impactMinor ?? Number.MAX_SAFE_INTEGER) - (a.impactMinor ?? Number.MAX_SAFE_INTEGER))
  return { findings, score: { known: Math.round((known / total) * 100), missing: Math.round((missing / total) * 100), stale: Math.round((stale / total) * 100), conflicting: Math.round((review.length / total) * 100), estimated: Math.round((estimated / total) * 100) } }
}

// ---------------------------------------------------------------- Why (accounting attribution, not causal proof)

export interface WhyResult {
  day: number
  date: ISODate
  opening: Minor
  inflows: Minor
  outflows: Minor
  closing: Minor
  drivers: { id: string; eventId: string | null; label: string; amountMinor: Minor; date: ISODate; state: string; evidence: string[] }[]
  windowDrivers: { id: string; label: string; amountMinor: Minor; date: ISODate }[]
  notCounted: { id: string; label: string; amountMinor: Minor; reason: string }[]
}

export function why(state: BusinessState, mode: PathMode, day: number, extra: CashLine[] = []): WhyResult {
  const p = cashNow(state, mode, extra)
  const upto = p.lines.filter((l) => l.day >= 1 && l.day <= day).sort((a, b) => a.day - b.day)
  const evOf = (id: string | null) => (id ? (state.events.find((e) => e.id === id)?.evidenceIds ?? []) : [])
  const notCounted = state.events
    .filter((e) => !e.cancelled && e.direction === 'in' && remainingOf(state, e) > 0 && !counts('in', effectiveDate(state, e).certainty, mode))
    .map((e) => ({ id: e.id, label: e.label, amountMinor: remainingOf(state, e), reason: `${effectiveDate(state, e).certainty} — not counted on the ${mode === 'safety' ? 'Safety' : 'Expected'} Path` }))
  return {
    day,
    date: addDays(state.business.asOf, day),
    opening: p.opening,
    inflows: upto.filter((l) => l.amountMinor > 0).reduce((a, l) => a + l.amountMinor, 0),
    outflows: -upto.filter((l) => l.amountMinor < 0).reduce((a, l) => a + l.amountMinor, 0),
    closing: balanceOn(p, day),
    drivers: upto.map((l) => ({ id: l.id, eventId: l.eventId, label: l.label, amountMinor: l.amountMinor, date: l.date, state: l.state, evidence: evOf(l.eventId) })),
    windowDrivers: upto.filter((l) => l.day > day - 14).map((l) => ({ id: l.id, label: l.label, amountMinor: l.amountMinor, date: l.date })),
    notCounted,
  }
}

// ---------------------------------------------------------------- Change Intelligence + materiality (N09 trigger)

export interface ChangeReport {
  changes: { kind: 'added' | 'removed' | 'amount' | 'date' | 'certainty' | 'settlement' | 'policy' | 'eligibility'; ref: string; detail: string }[]
  before: PathSummary
  after: PathSummary
  material: boolean
  reasons: string[]
}

export function changeIntel(prev: BusinessState, next: BusinessState, mode: PathMode = 'safety'): ChangeReport {
  const changes: ChangeReport['changes'] = []
  const pm = new Map(prev.events.map((e) => [e.id, e]))
  const nm = new Map(next.events.map((e) => [e.id, e]))
  for (const [id, e] of nm) {
    const o = pm.get(id)
    if (!o) changes.push({ kind: 'added', ref: id, detail: `${e.label} ${fmtMoney(e.amountMinor)} on ${e.dueDate}` })
    else {
      if (o.amountMinor !== e.amountMinor) changes.push({ kind: 'amount', ref: id, detail: `${fmtMoney(o.amountMinor)} → ${fmtMoney(e.amountMinor)}` })
      if (o.dueDate !== e.dueDate) changes.push({ kind: 'date', ref: id, detail: `${o.dueDate} → ${e.dueDate}` })
      if (o.certainty !== e.certainty) changes.push({ kind: 'certainty', ref: id, detail: `${o.certainty} → ${e.certainty}` })
      if (JSON.stringify(o.changePaths.map((c) => [c.id, c.available, c.agreement])) !== JSON.stringify(e.changePaths.map((c) => [c.id, c.available, c.agreement]))) changes.push({ kind: 'eligibility', ref: id, detail: 'Intervention availability or agreement changed' })
    }
  }
  for (const id of pm.keys()) if (!nm.has(id)) changes.push({ kind: 'removed', ref: id, detail: pm.get(id)!.label })
  const ps = new Set(prev.settlements.map((s) => s.id))
  for (const s of next.settlements) if (!ps.has(s.id)) changes.push({ kind: 'settlement', ref: s.eventId, detail: `Actual ${fmtMoney(s.amountMinor)} on ${s.date} (${s.bankTxnId})` })
  if (prev.policy.version !== next.policy.version || prev.policy.reserveMinor !== next.policy.reserveMinor) changes.push({ kind: 'policy', ref: next.policy.version, detail: `Reserve ${fmtMoney(prev.policy.reserveMinor)} → ${fmtMoney(next.policy.reserveMinor)}` })
  if (JSON.stringify(prev.facilities.map((f) => [f.id, f.enabled, f.status])) !== JSON.stringify(next.facilities.map((f) => [f.id, f.enabled, f.status]))) changes.push({ kind: 'eligibility', ref: 'facilities', detail: 'Financing facility enabled/status changed' })
  const before = summary(cashNow(prev, mode))
  const after = summary(cashNow(next, mode))
  const reasons: string[] = []
  const thr = next.policy.materialityMinor
  if (Math.abs(after.low - before.low) >= thr) reasons.push(`Projected low moved ${fmtMoney(after.low - before.low, { sign: true })}`)
  if (after.firstBreachDay !== before.firstBreachDay) reasons.push(`First breach ${before.firstBreachDay ? 'D' + before.firstBreachDay : 'none'} → ${after.firstBreachDay ? 'D' + after.firstBreachDay : 'none'}`)
  if (changes.some((c) => c.kind === 'settlement' || c.kind === 'eligibility' || c.kind === 'policy')) reasons.push('Settlement, eligibility or policy change')
  return { changes, before, after, material: reasons.length > 0, reasons }
}

// ---------------------------------------------------------------- N06 Business Decision Graph & Financial Chain Reaction

export interface ChainReaction {
  eventId: string
  label: string
  amountMinor: Minor
  date: ISODate
  day: number
  affectedFrom: number
  affectedTo: number
  deltaMinor: Minor
  kpi: { lowBefore: Minor; lowAfter: Minor; breachBefore: number | null; breachAfter: number | null }
  obligationsAtRisk: { id: string; label: string; day: number; amountMinor: Minor; balanceAfter: Minor }[]
  interventions: string[]
  evidence: string[]
  counterparty: string
  narrative: string
}

/** Exact model deltas of one event: what the path looks like with vs. without it. No causal claim beyond arithmetic. */
export function chainReaction(state: BusinessState, mode: PathMode, eventId: string): ChainReaction | null {
  const e = state.events.find((x) => x.id === eventId)
  if (!e) return null
  const withE = cashNow(state, mode)
  const without = cashNow({ ...state, events: state.events.map((x) => (x.id === eventId ? { ...x, cancelled: true } : x)) }, mode)
  const line = withE.lines.find((l) => l.eventId === eventId && l.origin !== 'settlement')
  const day = line?.day ?? diffDays(e.dueDate, state.business.asOf)
  const delta = line?.amountMinor ?? 0
  const atRisk = withE.lines
    .filter((l) => l.amountMinor < 0 && l.day >= day && l.day <= withE.horizon && l.eventId !== eventId)
    .map((l) => ({ id: l.eventId ?? l.id, label: l.label, day: l.day, amountMinor: -l.amountMinor, balanceAfter: balanceOn(withE, l.day) }))
    .filter((o) => o.balanceAfter < state.policy.reserveMinor)
  const cp = state.counterparties.find((c) => c.id === e.counterpartyId)?.name ?? e.counterpartyId
  return {
    eventId,
    label: e.label,
    amountMinor: delta,
    date: line?.date ?? e.dueDate,
    day,
    affectedFrom: day,
    affectedTo: withE.horizon,
    deltaMinor: delta,
    kpi: { lowBefore: without.low, lowAfter: withE.low, breachBefore: without.firstBreachDay, breachAfter: withE.firstBreachDay },
    obligationsAtRisk: atRisk,
    interventions: e.changePaths.map((c) => c.id),
    evidence: e.evidenceIds,
    counterparty: cp,
    narrative: delta
      ? `${e.label} shifts every closing balance from D${day} to D${withE.horizon} by ${fmtMoney(delta, { sign: true })}. Without it the projected low would be ${fmtMoney(without.low)}; with it ${fmtMoney(withE.low)}. ${atRisk.length} later obligation(s) land on days below reserve.`
      : `${e.label} is not counted on this path, so it moves no balance.`,
  }
}

export interface GraphNode {
  id: string
  type: 'event' | 'counterparty' | 'intervention' | 'constraint' | 'kpi' | 'evidence'
  label: string
  weight: number
}
export interface GraphEdge {
  from: string
  to: string
  type: 'pays' | 'receives' | 'moves' | 'supports' | 'binds' | 'drives'
}

export function decisionGraph(state: BusinessState, mode: PathMode = 'safety'): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const p = cashNow(state, mode)
  const nodes: GraphNode[] = [{ id: 'kpi:low', type: 'kpi', label: `Projected low ${fmtMoney(p.low, { compact: true })} D${p.lowDay}`, weight: 3 }, { id: 'c:reserve', type: 'constraint', label: `Reserve ${fmtMoney(state.policy.reserveMinor, { compact: true })}`, weight: 2 }]
  const edges: GraphEdge[] = [{ from: 'c:reserve', to: 'kpi:low', type: 'binds' }]
  const lines = baseLines(state, mode).filter((l) => l.day >= 1 && l.day <= p.lowDay)
  for (const l of lines) {
    if (!l.eventId) continue
    nodes.push({ id: `e:${l.eventId}`, type: 'event', label: `${l.label} ${fmtMoney(l.amountMinor, { compact: true, sign: true })}`, weight: Math.abs(l.amountMinor) / 1e6 })
    edges.push({ from: `e:${l.eventId}`, to: 'kpi:low', type: 'drives' })
    const cid = `cp:${l.counterpartyId}`
    if (!nodes.some((n) => n.id === cid)) nodes.push({ id: cid, type: 'counterparty', label: state.counterparties.find((c) => c.id === l.counterpartyId)?.name ?? l.counterpartyId, weight: 1 })
    edges.push({ from: cid, to: `e:${l.eventId}`, type: l.amountMinor > 0 ? 'pays' : 'receives' })
    const ev = state.events.find((x) => x.id === l.eventId)
    for (const cp of ev?.changePaths ?? []) {
      if (!nodes.some((n) => n.id === `i:${cp.id}`)) nodes.push({ id: `i:${cp.id}`, type: 'intervention', label: `${cp.id} · ${cp.label}`, weight: 1.5 })
      edges.push({ from: `i:${cp.id}`, to: `e:${l.eventId}`, type: 'moves' })
    }
  }
  return { nodes, edges }
}
