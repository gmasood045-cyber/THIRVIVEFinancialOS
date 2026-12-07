// Daily dated cash engine. C(t) = C(t−1) + F(t) + Σᵢ a(i,t)·x(i). All events in a day net at end of day
// (fixture ordering rule; production must detect intra-day liquidity if timestamps matter).
import type { BusinessState, CashEvent, CashLine, CashPath, Category, Certainty, DayRow, DistrictId, ISODate, Minor, PathMode, RecurringRule, WeekRow } from './types.ts'
import { addDays, addMonths, diffDays, mulberry32, normal, percentile, phaseOfWeek, weekOfDay } from './util.ts'

export const DISTRICT_OF: Record<Category, DistrictId> = {
  receivable: 'customers',
  receipt: 'customers',
  sales: 'customers',
  payable: 'suppliers',
  payroll: 'payroll',
  tax: 'payroll',
  rent: 'operations',
  subscription: 'operations',
  operating: 'operations',
  discretionary: 'operations',
  loan_repayment: 'funding',
  financing: 'funding',
  capex: 'operations',
  investment_return: 'operations',
  fee: 'operations',
  other: 'operations',
}

/** Which certainty tiers count on which path. Outflows always count; uncertain inflows never count. */
export function counts(direction: 'in' | 'out', certainty: Certainty, mode: PathMode): boolean {
  if (direction === 'out') return true
  if (certainty === 'committed') return true
  return certainty === 'expected' && mode === 'expected'
}

export const signed = (e: { direction: 'in' | 'out' }, amount: Minor): Minor => (e.direction === 'in' ? amount : -amount)

export function settledAmount(state: BusinessState, eventId: string): Minor {
  let s = 0
  for (const x of state.settlements) if (x.eventId === eventId) s += x.amountMinor
  return s
}

export function remainingOf(state: BusinessState, e: CashEvent): Minor {
  return Math.max(0, e.amountMinor - settledAmount(state, e.id))
}

/** Effective scheduled date of an open event: overdue payables fall on day 1; overdue receivables wait for follow-up. */
export function effectiveDate(state: BusinessState, e: CashEvent): { date: ISODate; overdue: boolean; certainty: Certainty } {
  const asOf = state.business.asOf
  if (e.dueDate > asOf) return { date: e.dueDate, overdue: false, certainty: e.certainty }
  if (e.direction === 'out') return { date: addDays(asOf, 1), overdue: true, certainty: e.certainty }
  const cp = state.counterparties.find((c) => c.id === e.counterpartyId)
  const wait = Math.max(7, cp?.avgDaysLate ?? 7)
  return { date: addDays(asOf, wait), overdue: true, certainty: e.certainty === 'uncertain' ? 'uncertain' : 'expected' }
}

/** Opening balance at the start of day 1, including settlements recorded on/before the as-of date. */
export function openingBalance(state: BusinessState): Minor {
  let o = state.business.openingMinor
  for (const s of state.settlements) {
    if (s.date > state.business.asOf) continue
    const e = state.events.find((x) => x.id === s.eventId)
    if (e) o += signed(e, s.amountMinor)
  }
  return o
}

/** Base cash lines: one line per open economic event (remaining amount) plus one actual line per settlement. */
export function baseLines(state: BusinessState, mode: PathMode): CashLine[] {
  const asOf = state.business.asOf
  const out: CashLine[] = []
  for (const e of state.events) {
    if (e.cancelled) continue
    const rem = remainingOf(state, e)
    if (rem <= 0) continue
    const eff = effectiveDate(state, e)
    if (!counts(e.direction, eff.certainty, mode)) continue
    out.push({
      id: `L-${e.id}`,
      eventId: e.id,
      date: eff.date,
      day: diffDays(eff.date, asOf),
      amountMinor: signed(e, rem),
      state: eff.certainty,
      origin: eff.overdue ? 'overdue' : 'base',
      label: e.label,
      category: e.category,
      counterpartyId: e.counterpartyId,
      district: DISTRICT_OF[e.category],
    })
  }
  for (const s of state.settlements) {
    if (s.date <= asOf) continue
    const e = state.events.find((x) => x.id === s.eventId)
    if (!e) continue
    out.push({
      id: `S-${s.id}`,
      eventId: e.id,
      date: s.date,
      day: diffDays(s.date, asOf),
      amountMinor: signed(e, s.amountMinor),
      state: 'actual',
      origin: 'settlement',
      label: `Settled · ${e.label}`,
      category: e.category,
      counterpartyId: e.counterpartyId,
      district: DISTRICT_OF[e.category],
    })
  }
  return out
}

export function computePath(opening: Minor, reserve: Minor, asOf: ISODate, horizon: number, lines: CashLine[], mode: PathMode): CashPath {
  const byDay = new Map<number, CashLine[]>()
  for (const l of lines) {
    if (l.day < 1 || l.day > horizon) continue
    const a = byDay.get(l.day)
    if (a) a.push(l)
    else byDay.set(l.day, [l])
  }
  const days: DayRow[] = []
  let bal = opening
  let low = Number.POSITIVE_INFINITY
  let lowDay = 1
  let firstBreachDay: number | null = null
  let firstNegativeDay: number | null = null
  for (let d = 1; d <= horizon; d++) {
    const ls = byDay.get(d) ?? []
    let inflow = 0
    let outflow = 0
    for (const l of ls) {
      if (l.amountMinor > 0) inflow += l.amountMinor
      else outflow -= l.amountMinor
    }
    const op = bal
    bal = bal + inflow - outflow
    if (bal < low) {
      low = bal
      lowDay = d
    }
    if (firstBreachDay === null && bal < reserve) firstBreachDay = d
    if (firstNegativeDay === null && bal < 0) firstNegativeDay = d
    days.push({ day: d, date: addDays(asOf, d), week: weekOfDay(d), opening: op, inflow, outflow, closing: bal, lineIds: ls.map((l) => l.id) })
  }
  const weeks: WeekRow[] = []
  for (let w = 1; w <= Math.ceil(horizon / 7); w++) {
    const ds = days.filter((r) => r.week === w)
    if (!ds.length) continue
    weeks.push({
      week: w,
      startDay: ds[0].day,
      endDay: ds[ds.length - 1].day,
      opening: ds[0].opening,
      inflow: ds.reduce((s, r) => s + r.inflow, 0),
      outflow: ds.reduce((s, r) => s + r.outflow, 0),
      closing: ds[ds.length - 1].closing,
      minClosing: Math.min(...ds.map((r) => r.closing)),
      phase: phaseOfWeek(w),
    })
  }
  if (!days.length) low = opening
  return {
    mode,
    opening,
    reserve,
    horizon,
    days,
    weeks,
    low,
    lowDay,
    firstBreachDay,
    firstNegativeDay,
    negativeShortfall: Math.max(0, -low),
    reserveGap: Math.max(0, reserve - low),
    ending: bal,
    lines,
  }
}

/** Cash Now: 13-week daily path for the canonical state, optionally with extra conditional/scenario lines. */
export function cashNow(state: BusinessState, mode: PathMode, extra: CashLine[] = [], horizon = state.business.horizonDays): CashPath {
  const lines = [...baseLines(state, mode), ...extra]
  return computePath(openingBalance(state), state.policy.reserveMinor, state.business.asOf, horizon, lines, mode)
}

export const balanceOn = (p: CashPath, day: number): Minor => (day <= 0 ? p.opening : (p.days[Math.min(day, p.days.length) - 1]?.closing ?? p.ending))

// ---------------------------------------------------------------- recurring rules beyond explicit events

export function ruleOccurrences(rule: RecurringRule, from: ISODate, to: ISODate, asOf: ISODate): { date: ISODate; amountMinor: Minor }[] {
  const out: { date: ISODate; amountMinor: Minor }[] = []
  for (let k = 0; k < 2000; k++) {
    const date =
      rule.cadence === 'weekly'
        ? addDays(rule.anchorDate, 7 * k)
        : addMonths(rule.anchorDate, k * (rule.cadence === 'monthly' ? 1 : rule.cadence === 'quarterly' ? 3 : 12))
    if (date > to) break
    if (rule.endDate && date > rule.endDate) break
    if (date < from || date <= rule.materializedUntil || date <= asOf) continue
    const years = diffDays(date, asOf) / 365
    const season = rule.seasonality ? rule.seasonality[Number(date.slice(5, 7)) - 1] ?? 1 : 1
    out.push({ date, amountMinor: Math.round(rule.amountMinor * Math.pow(1 + rule.growthPctYear / 100, years) * season) })
  }
  return out
}

export function ruleLines(state: BusinessState, mode: PathMode, toDate: ISODate, opts: { inflowGrowthOverride?: number; costInflationAdd?: number } = {}): CashLine[] {
  const asOf = state.business.asOf
  const out: CashLine[] = []
  for (const r of state.recurring) {
    if (!counts(r.direction, r.certainty, mode)) continue
    const rr = { ...r }
    if (r.direction === 'in' && opts.inflowGrowthOverride !== undefined) rr.growthPctYear = opts.inflowGrowthOverride
    if (r.direction === 'out' && opts.costInflationAdd) rr.growthPctYear = r.growthPctYear + opts.costInflationAdd
    for (const o of ruleOccurrences(rr, addDays(asOf, 1), toDate, asOf)) {
      out.push({
        id: `R-${r.id}-${o.date}`,
        eventId: null,
        date: o.date,
        day: diffDays(o.date, asOf),
        amountMinor: r.direction === 'in' ? o.amountMinor : -o.amountMinor,
        state: r.certainty,
        origin: 'rule',
        label: r.label,
        category: r.category,
        counterpartyId: r.counterpartyId ?? 'internal',
        district: DISTRICT_OF[r.category],
      })
    }
  }
  return out
}

/** Lines from approved/hired staffing and approved investments (proposals stay out of the baseline). */
export function commitmentLines(state: BusinessState, toDate: ISODate): CashLine[] {
  const asOf = state.business.asOf
  const out: CashLine[] = []
  for (const s of state.staffing) {
    if (s.status === 'proposed') continue
    out.push(...hireLines(s.id, s.role, s.startOptions[0], s.monthlyCostMinor, s.oneOffCostMinor, asOf, toDate))
  }
  for (const i of state.investments) {
    if (i.status !== 'approved') continue
    out.push(...investLines(i.id, i.label, i.dateOptions[0], i.capexMinor, i.monthlyNetReturnMinor, i.returnLagMonths, asOf, toDate))
  }
  return out
}

export function hireLines(id: string, role: string, start: ISODate, monthly: Minor, oneOff: Minor, asOf: ISODate, toDate: ISODate, interventionId?: string): CashLine[] {
  const out: CashLine[] = []
  if (oneOff > 0 && start > asOf && start <= toDate)
    out.push({ id: `H-${id}-${start}-setup`, eventId: null, date: start, day: diffDays(start, asOf), amountMinor: -oneOff, state: 'conditional', origin: 'hire', label: `${role} · recruiting & setup`, category: 'payroll', counterpartyId: 'employees', interventionId, district: 'payroll' })
  for (let k = 0; k < 60; k++) {
    const d = addMonths(start, k)
    if (d > toDate) break
    if (d <= asOf) continue
    out.push({ id: `H-${id}-${d}`, eventId: null, date: d, day: diffDays(d, asOf), amountMinor: -monthly, state: 'conditional', origin: 'hire', label: `${role} · payroll`, category: 'payroll', counterpartyId: 'employees', interventionId, district: 'payroll' })
  }
  return out
}

export function investLines(id: string, label: string, date: ISODate, capex: Minor, monthlyReturn: Minor, lag: number, asOf: ISODate, toDate: ISODate, interventionId?: string): CashLine[] {
  const out: CashLine[] = []
  if (date > asOf && date <= toDate)
    out.push({ id: `I-${id}-${date}`, eventId: null, date, day: diffDays(date, asOf), amountMinor: -capex, state: 'conditional', origin: 'capex', label: `${label} · capex`, category: 'capex', counterpartyId: 'internal', interventionId, district: 'operations' })
  for (let k = lag; k < 60; k++) {
    const d = addMonths(date, k)
    if (d > toDate) break
    if (d <= asOf) continue
    out.push({ id: `I-${id}-r-${d}`, eventId: null, date: d, day: diffDays(d, asOf), amountMinor: monthlyReturn, state: 'conditional', origin: 'return', label: `${label} · net contribution`, category: 'investment_return', counterpartyId: 'customers-retail', interventionId, district: 'operations' })
  }
  return out
}

// ---------------------------------------------------------------- Cash Ahead (12 months) & Strategic Outlook (24–36 months)

export interface PeriodRow {
  index: number
  key: string
  start: ISODate
  end: ISODate
  opening: Minor
  inflow: Minor
  outflow: Minor
  closing: Minor
  minClosing: Minor
  source: 'daily' | 'mixed' | 'rules'
  inflowUnknown: boolean
  bandLow: Minor
  bandHigh: Minor
}

export interface HorizonResult {
  mode: PathMode
  rows: PeriodRow[]
  low: Minor
  lowKey: string
  ending: Minor
  runwayEndKey: string | null
  breachKeys: string[]
  inflowCoverageEnds: ISODate
  assumptions: string[]
}

function aggregate(state: BusinessState, mode: PathMode, lines: CashLine[], periods: { key: string; start: ISODate; end: ISODate }[], seed: number): HorizonResult {
  const asOf = state.business.asOf
  const opening = openingBalance(state)
  const reserve = state.policy.reserveMinor
  const lastDay = diffDays(periods[periods.length - 1].end, asOf)
  const deltas = new Float64Array(lastDay + 2)
  const inD = new Float64Array(lastDay + 2)
  const outD = new Float64Array(lastDay + 2)
  for (const l of lines) {
    if (l.day < 1 || l.day > lastDay) continue
    deltas[l.day] += l.amountMinor
    if (l.amountMinor > 0) inD[l.day] += l.amountMinor
    else outD[l.day] -= l.amountMinor
  }
  const hasInflowRuleAfter = (d: ISODate) => state.recurring.some((r) => r.direction === 'in' && counts('in', r.certainty, mode) && (!r.endDate || r.endDate >= d))
  const dailyEnd = addDays(asOf, state.business.horizonDays)
  const rows: PeriodRow[] = []
  let bal = opening
  // Seeded uncertainty band (assumed coefficient of variation per tier); disclosed as an assumption band, not a calibrated interval.
  const rng = mulberry32(seed)
  const sims = 240
  const simBal = new Float64Array(sims).fill(opening)
  let low = Number.POSITIVE_INFINITY
  let lowKey = periods[0].key
  let runwayEndKey: string | null = null
  const breachKeys: string[] = []
  periods.forEach((p, i) => {
    const s = Math.max(1, diffDays(p.start, asOf))
    const e = diffDays(p.end, asOf)
    const op = bal
    let inflow = 0
    let outflow = 0
    let mn = Number.POSITIVE_INFINITY
    for (let d = s; d <= e; d++) {
      bal += deltas[d]
      inflow += inD[d]
      outflow += outD[d]
      if (bal < mn) mn = bal
    }
    if (mn === Number.POSITIVE_INFINITY) mn = bal
    for (let k = 0; k < sims; k++) simBal[k] += inflow * (1 + 0.08 * Math.sqrt(i + 1) * normal(rng) * (mode === 'expected' ? 1 : 0.5)) - outflow * (1 + 0.02 * normal(rng))
    const sorted = Array.from(simBal).sort((a, b) => a - b)
    const source: PeriodRow['source'] = p.end <= dailyEnd ? 'daily' : p.start > dailyEnd ? 'rules' : 'mixed'
    rows.push({ index: i + 1, key: p.key, start: p.start, end: p.end, opening: op, inflow, outflow, closing: bal, minClosing: mn, source, inflowUnknown: p.end > dailyEnd && !hasInflowRuleAfter(p.start), bandLow: Math.round(Math.min(percentile(sorted, 0.1), bal)), bandHigh: Math.round(Math.max(percentile(sorted, 0.9), bal)) })
    if (mn < low) {
      low = mn
      lowKey = p.key
    }
    if (mn < reserve) breachKeys.push(p.key)
    if (runwayEndKey === null && mn < 0) runwayEndKey = p.key
  })
  const covEnd = state.recurring.filter((r) => r.direction === 'in').reduce((m, r) => (r.endDate && r.endDate > m ? r.endDate : !r.endDate ? '9999-12-31' : m), dailyEnd)
  return {
    mode,
    rows,
    low,
    lowKey,
    ending: bal,
    runwayEndKey,
    breachKeys,
    inflowCoverageEnds: covEnd,
    assumptions: state.recurring.filter((r) => r.assumption).map((r) => r.label),
  }
}

export function monthPeriods(asOf: ISODate, months: number) {
  const first = addDays(asOf, 1)
  const out: { key: string; start: ISODate; end: ISODate }[] = []
  let start = first
  for (let i = 0; i < months; i++) {
    const nextMonth = addMonths(start.slice(0, 8) + '01', 1)
    const end = addDays(nextMonth, -1)
    out.push({ key: start.slice(0, 7), start, end })
    start = nextMonth
  }
  return out
}

export function quarterPeriods(asOf: ISODate, quarters: number) {
  const months = monthPeriods(asOf, quarters * 3)
  const out: { key: string; start: ISODate; end: ISODate }[] = []
  for (let q = 0; q < quarters; q++) {
    const a = months[q * 3]
    const b = months[q * 3 + 2]
    out.push({ key: `Q${q + 1} · ${a.key}`, start: a.start, end: b.end })
  }
  return out
}

/** All daily lines out to a date: explicit events (incl. beyond 13 weeks), recurring rules, approved commitments, extras. */
export function extendedLines(state: BusinessState, mode: PathMode, toDate: ISODate, extra: CashLine[] = [], ruleOpts: { inflowGrowthOverride?: number; costInflationAdd?: number } = {}): CashLine[] {
  return [...baseLines(state, mode), ...ruleLines(state, mode, toDate, ruleOpts), ...commitmentLines(state, toDate), ...extra]
}

export function cashAhead(state: BusinessState, mode: PathMode, extra: CashLine[] = [], months = 12): HorizonResult {
  const periods = monthPeriods(state.business.asOf, months)
  const lines = extendedLines(state, mode, periods[periods.length - 1].end, extra)
  return aggregate(state, mode, lines, periods, 7)
}

export interface OutlookScenario {
  id: 'conservative' | 'expected' | 'growth'
  label: string
  assumptions: string[]
  result: HorizonResult
}

export function strategicOutlook(state: BusinessState, quarters = 12, growthExtra: CashLine[] = []): OutlookScenario[] {
  const periods = quarterPeriods(state.business.asOf, quarters)
  const to = periods[periods.length - 1].end
  const p = state.planning
  const conservative = aggregate(state, 'safety', extendedLines(state, 'safety', to, [], { inflowGrowthOverride: 0, costInflationAdd: p.costInflationPctYear + 2 }), periods, 11)
  const expected = aggregate(state, 'expected', extendedLines(state, 'expected', to, [], { costInflationAdd: p.costInflationPctYear }), periods, 13)
  const out: OutlookScenario[] = [
    { id: 'conservative', label: 'Conservative', assumptions: ['Committed inflows only', 'No revenue growth', `Cost inflation +${p.costInflationPctYear + 2}%/yr above rule growth`], result: conservative },
    { id: 'expected', label: 'Expected', assumptions: ['Committed + expected inflows', 'Rule growth rates as entered', `Cost inflation +${p.costInflationPctYear}%/yr`], result: expected },
  ]
  if (state.policy.growthIntent || growthExtra.length) {
    const growth = aggregate(state, 'expected', extendedLines(state, 'expected', to, growthExtra, { costInflationAdd: p.costInflationPctYear }), periods, 17)
    out.push({ id: 'growth', label: 'Growth', assumptions: ['Expected path', 'Proposed hires / investments at their earliest feasible dates', 'Financing only where verified'], result: growth })
  }
  return out
}
