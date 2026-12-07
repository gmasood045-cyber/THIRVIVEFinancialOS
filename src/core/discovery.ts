// N04 Automatic Intervention Discovery. Candidates are derived from the canonical records' legitimate change
// paths, financing facilities, revenue-leakage findings, staffing plans and investment opportunities.
// Nothing here is hard-coded to a fixture: the TV-PYC-91-v1 interventions arrive as change paths on its events.
import { DISTRICT_OF, counts, effectiveDate, hireLines, investLines, remainingOf, signed } from './cash.ts'
import type { BusinessState, CashEvent, CashLine, ChangePath, DistrictId, ISODate, Minor, PathMode } from './types.ts'
import { addDays, diffDays } from './util.ts'

export type CandidateKind = 'recover' | 'protect' | 'adjust' | 'fund' | 'hire' | 'invest' | 'reduce'
export type Eligibility = 'eligible' | 'unavailable' | 'disabled' | 'needs_evidence' | 'ineligible'

export interface CandidateOption {
  key: string
  label: string
  date: ISODate
  costMinor: Minor
  valueMinor: Minor
  lines: CashLine[]
  /** Revolving facility: the drawn amount q is an integer decision variable (EGP). */
  continuous?: { maxMinor: Minor; rate: number; drawDate: ISODate; repaymentDate: ISODate; feeMinor: Minor }
}

export interface Candidate {
  id: string
  code: string
  kind: CandidateKind
  title: string
  detail: string
  source: { type: 'event' | 'facility' | 'leakage' | 'staffing' | 'investment'; id: string }
  targetEventId?: string
  counterpartyId: string
  district: DistrictId
  options: CandidateOption[]
  eligibility: Eligibility
  reasons: string[]
  prerequisites: string[]
  evidenceIds: string[]
  agreement?: string
  disruption: number
  effortHours: number
  debtMinor: Minor
  conflictsWith: string[]
  dependsOn: string[]
}

export interface Exclusion {
  ref: string
  label: string
  reason: string
}

export interface Discovery {
  candidates: Candidate[]
  exclusions: Exclusion[]
}

const line = (p: Omit<CashLine, 'day'>, asOf: ISODate): CashLine => ({ ...p, day: diffDays(p.date, asOf) })

/** Complete dated effect of moving/reducing/cancelling an event: reversal of the original entry, reinsertion, fees. */
export function changePathLines(state: BusinessState, e: CashEvent, cp: ChangePath, opt: { key: string; date: ISODate; feeMinor: Minor }, mode: PathMode, code: string): CashLine[] {
  const asOf = state.business.asOf
  const rem = remainingOf(state, e)
  const eff = effectiveDate(state, e)
  const district = DISTRICT_OF[e.category]
  const out: CashLine[] = []
  const baseCounted = counts(e.direction, eff.certainty, mode)
  const newCertainty = cp.kind === 'accelerate' && cp.agreement === 'confirmed' ? 'committed' : e.certainty
  const newCounted = counts(e.direction, newCertainty, mode)
  const common = { eventId: e.id, category: e.category, counterpartyId: e.counterpartyId, interventionId: code, district }
  if (cp.kind === 'accelerate' || cp.kind === 'defer') {
    if (rem > 0 && baseCounted) out.push(line({ ...common, id: `${code}:${opt.key}:REV`, date: eff.date, amountMinor: -signed(e, rem), state: 'conditional', origin: 'reversal', label: `Reverse ${e.id} on original date` }, asOf))
    if (rem > 0 && newCounted) out.push(line({ ...common, id: `${code}:${opt.key}:NEW`, date: opt.date, amountMinor: signed(e, rem), state: 'conditional', origin: 'reinsert', label: `${e.id} moved to ${opt.date}` }, asOf))
  } else if (cp.kind === 'reduce') {
    const r = Math.min(rem, cp.reductionMinor ?? 0)
    if (r > 0 && baseCounted) out.push(line({ ...common, id: `${code}:${opt.key}:RED`, date: eff.date, amountMinor: e.direction === 'out' ? r : -r, state: 'conditional', origin: 'reduction', label: `Reduce ${e.id}` }, asOf))
  } else if (cp.kind === 'cancel') {
    if (rem > 0 && baseCounted) out.push(line({ ...common, id: `${code}:${opt.key}:CAN`, date: eff.date, amountMinor: -signed(e, rem), state: 'conditional', origin: 'reversal', label: `Cancel ${e.id}` }, asOf))
  }
  if (opt.feeMinor > 0) out.push(line({ ...common, eventId: null, category: 'fee', id: `${code}:${opt.key}:FEE`, date: cp.feeDate ?? opt.date, amountMinor: -opt.feeMinor, state: 'conditional', origin: 'fee', label: `${code} cost (fee/discount)` }, asOf))
  return out
}

const KIND_OF_PATH: Record<ChangePath['kind'], (e: CashEvent) => CandidateKind> = {
  accelerate: () => 'recover',
  defer: (e) => (e.category === 'payable' ? 'protect' : 'adjust'),
  reduce: () => 'reduce',
  cancel: () => 'reduce',
}

export function discoverInterventions(state: BusinessState, mode: PathMode = 'safety', opts: { includeGrowth?: boolean; evalEnd?: ISODate } = {}): Discovery {
  const asOf = state.business.asOf
  const pol = state.policy
  const candidates: Candidate[] = []
  const exclusions: Exclusion[] = []
  const cpName = (id: string) => state.counterparties.find((c) => c.id === id)?.name ?? id
  const evalEnd = opts.evalEnd ?? addDays(asOf, state.business.horizonDays)

  for (const e of state.events) {
    if (e.cancelled) continue
    const rem = remainingOf(state, e)
    if (e.mandatory) {
      if (e.changePaths.length) exclusions.push({ ref: e.id, label: e.label, reason: 'Mandatory legal/contractual obligation — change paths ignored; never relaxed automatically.' })
      continue
    }
    if (rem <= 0) {
      if (e.changePaths.length) exclusions.push({ ref: e.id, label: e.label, reason: 'Fully settled — nothing left to move (prevents duplicate collection).' })
      continue
    }
    for (const cp of e.changePaths) {
      const reasons: string[] = []
      let eligibility: Eligibility = 'eligible'
      const cpc = state.counterparties.find((c) => c.id === e.counterpartyId)
      let options = cp.options
      if (cp.kind === 'defer' && e.category === 'payable') {
        options = options.filter((o) => diffDays(o.date, e.dueDate) <= pol.maxSupplierDeferralDays)
        if (!options.length) {
          eligibility = 'ineligible'
          reasons.push(`Deferral exceeds policy maximum of ${pol.maxSupplierDeferralDays} days.`)
        }
        if (cpc?.critical && pol.protectCriticalSuppliers) {
          eligibility = 'ineligible'
          reasons.push('Critical supplier is protected by policy.')
        }
      }
      if (!cp.available) {
        eligibility = 'unavailable'
        reasons.push('Marked unavailable (e.g. counterparty declined or evidence withdrawn).')
      } else if (cp.agreement === 'none') {
        eligibility = 'ineligible'
        reasons.push('No agreement exists — THIRVIVE never assumes a counterparty commitment.')
      } else if (cp.agreement === 'requested') {
        if (eligibility === 'eligible') eligibility = 'needs_evidence'
        reasons.push('Requested but not yet agreed — needs written confirmation before it can count.')
      }
      if (eligibility === 'eligible') reasons.push(`Agreement: ${cp.agreement}. ${cp.requires}.`)
      if (rem < e.amountMinor) reasons.push(`Partially settled: only the remaining ${rem / 100} ${e.currency} can move.`)
      const opts2: CandidateOption[] = (options.length ? options : cp.options).map((o) => {
        const lines = changePathLines(state, e, cp, o, mode, cp.id)
        const benefit = cp.kind === 'reduce' ? Math.min(rem, cp.reductionMinor ?? 0) : cp.kind === 'cancel' ? rem : 0
        return { key: o.key, label: o.label ?? `${cp.label} → ${o.date}`, date: o.date, costMinor: o.feeMinor, valueMinor: benefit, lines }
      })
      if (eligibility === 'eligible' && opts2.every((o) => o.lines.every((l) => l.origin === 'fee'))) {
        eligibility = 'needs_evidence'
        reasons.push(`No cash effect on the ${mode === 'safety' ? 'Safety' : 'Expected'} Path (event not counted there without confirmation).`)
      }
      candidates.push({
        id: cp.id,
        code: cp.id,
        kind: KIND_OF_PATH[cp.kind](e),
        title: cp.label,
        detail: `${e.label} · ${e.id} · ${cpName(e.counterpartyId)}`,
        source: { type: 'event', id: e.id },
        targetEventId: e.id,
        counterpartyId: e.counterpartyId,
        district: KIND_OF_PATH[cp.kind](e) === 'recover' ? 'recovery' : DISTRICT_OF[e.category],
        options: opts2,
        eligibility,
        reasons,
        prerequisites: [cp.requires],
        evidenceIds: [...cp.evidenceIds, ...e.evidenceIds],
        agreement: cp.agreement,
        disruption: cp.disruption ?? (cp.kind === 'defer' ? 2 : 1),
        effortHours: cp.kind === 'accelerate' ? 2 : 1,
        debtMinor: 0,
        conflictsWith: [],
        dependsOn: [],
      })
    }
    // Discovered opportunities without a legitimate change path stay visible but never enter the solver.
    if (!e.changePaths.length && e.dueDate > asOf && e.dueDate <= evalEnd) {
      if (e.direction === 'out' && e.discretionary) {
        const nd = addDays(e.dueDate, 30)
        const cp: ChangePath = { id: `AUTO-DEFER-${e.id}`, kind: 'defer', options: [{ key: '30d', date: nd, feeMinor: 0 }], agreement: 'confirmed', requires: 'Owner approval of internal discretionary spend', evidenceIds: [], label: `Defer discretionary ${e.label} 30 days`, available: true }
        candidates.push({
          id: cp.id,
          code: `D-${e.id}`,
          kind: 'adjust',
          title: cp.label,
          detail: `${e.label} · ${e.id} · internal discretionary spend`,
          source: { type: 'event', id: e.id },
          targetEventId: e.id,
          counterpartyId: e.counterpartyId,
          district: 'operations',
          options: [{ key: '30d', label: `Defer to ${nd}`, date: nd, costMinor: 0, valueMinor: 0, lines: changePathLines(state, e, cp, cp.options[0], mode, `D-${e.id}`) }],
          eligibility: 'eligible',
          reasons: ['Discovered: discretionary internal spend under owner control; deferral needs owner approval only.'],
          prerequisites: ['Owner approval'],
          evidenceIds: e.evidenceIds,
          agreement: 'owner',
          disruption: 1,
          effortHours: 0.5,
          debtMinor: 0,
          conflictsWith: [],
          dependsOn: [],
        })
      } else if (e.direction === 'out' && e.category === 'payable') {
        exclusions.push({ ref: e.id, label: e.label, reason: 'Supplier payable without a supplier agreement — a deferral request can be drafted, but no relief is counted until agreed.' })
      } else if (e.direction === 'in' && (e.category === 'receivable' || e.category === 'receipt')) {
        exclusions.push({ ref: e.id, label: e.label, reason: 'Receivable without an agreed earlier date — a reminder can be sent, but no earlier cash is assumed.' })
      }
    }
  }

  for (const f of state.facilities) {
    const reasons: string[] = []
    let eligibility: Eligibility = 'eligible'
    if (!pol.allowFinancing) {
      eligibility = 'ineligible'
      reasons.push('Policy does not permit new debt.')
    } else if (!f.enabled) {
      eligibility = 'disabled'
      reasons.push('Optional financing is disabled by default; it must be explicitly enabled as a conditional scenario.')
    } else if (!f.verified || f.status === 'hypothetical' || f.status === 'discussion' || f.status === 'term_sheet') {
      eligibility = 'needs_evidence'
      reasons.push(`Facility status "${f.status}"${f.verified ? '' : ', unverified'} — financing availability is never invented.`)
    } else reasons.push(`Verified ${f.status} facility. ${f.requires}.`)
    const fl = (id: string, date: ISODate, amount: Minor, origin: CashLine['origin'], label: string, category: CashLine['category']): CashLine => line({ id: `${f.id}:${id}`, eventId: null, date, amountMinor: amount, state: 'conditional', origin, label, category, counterpartyId: f.lenderId, interventionId: f.id, district: 'funding' }, asOf)
    let opt: CandidateOption
    if (f.kind === 'fixed') {
      const lines = [fl('DRAW', f.drawDate, f.drawMinor, 'draw', 'Facility draw (financing, not revenue)', 'financing'), fl('REPAY', f.repaymentDate, -f.repaymentMinor, 'repayment', 'Facility repayment incl. cost', 'loan_repayment')]
      if (f.feeMinor) lines.push(fl('FEE', f.drawDate, -f.feeMinor, 'fee', 'Facility fee', 'fee'))
      opt = { key: f.id, label: `${f.label}: draw ${f.drawMinor / 100} on ${f.drawDate}, repay ${f.repaymentMinor / 100} on ${f.repaymentDate}`, date: f.drawDate, costMinor: f.repaymentMinor - f.drawMinor + f.feeMinor, valueMinor: 0, lines }
    } else {
      opt = { key: f.id, label: `${f.label}: draw up to ${f.limitMinor / 100} on ${f.drawDate}, repay with ${(f.termRate * 100).toFixed(1)}% by ${f.repaymentDate}`, date: f.drawDate, costMinor: f.feeMinor, valueMinor: 0, lines: [], continuous: { maxMinor: f.limitMinor, rate: f.termRate, drawDate: f.drawDate, repaymentDate: f.repaymentDate, feeMinor: f.feeMinor } }
    }
    candidates.push({
      id: f.id,
      code: f.id,
      kind: 'fund',
      title: f.label,
      detail: `${cpName(f.lenderId)} · ${f.status}${f.verified ? ' · verified' : ''}`,
      source: { type: 'facility', id: f.id },
      counterpartyId: f.lenderId,
      district: 'funding',
      options: [opt],
      eligibility,
      reasons,
      prerequisites: [f.requires],
      evidenceIds: f.evidenceIds,
      disruption: 1,
      effortHours: 2,
      debtMinor: f.kind === 'fixed' ? f.drawMinor : f.limitMinor,
      conflictsWith: [],
      dependsOn: [],
    })
  }

  for (const lk of state.leakage) {
    if (lk.status === 'rejected' || lk.status === 'recovered') continue
    const reasons: string[] = []
    let eligibility: Eligibility = 'eligible'
    if (lk.status === 'needs_evidence' || lk.confidence === 'weak') {
      eligibility = 'needs_evidence'
      reasons.push('Entitlement not yet qualified — evidence too weak to count.')
    } else reasons.push(`Qualified ${lk.kind.replace('_', ' ')} · ${lk.confidence} evidence.`)
    let lines: CashLine[] = []
    let value = lk.amountMinor
    const linked = lk.linkedEventId ? state.events.find((x) => x.id === lk.linkedEventId) : undefined
    if (linked) {
      const cp: ChangePath = { id: lk.id, kind: 'accelerate', options: [{ key: lk.id, date: lk.expectedDate, feeMinor: lk.feeMinor }], agreement: 'confirmed', requires: 'Collection agreed with counterparty', evidenceIds: lk.evidenceIds, label: lk.label, available: true }
      if (lk.kind === 'renegotiation') {
        const occ = state.events.filter((x) => x.recurringRuleId && x.recurringRuleId === linked.recurringRuleId && x.dueDate >= lk.expectedDate && !x.cancelled)
        const pct = lk.reductionPct ?? 0
        lines = occ.map((x) => line({ id: `${lk.id}:${x.id}:RED`, eventId: x.id, date: effectiveDate(state, x).date, amountMinor: Math.round(remainingOf(state, x) * pct), state: 'conditional', origin: 'reduction', label: `Renegotiated ${x.label}`, category: x.category, counterpartyId: x.counterpartyId, interventionId: lk.id, district: 'operations' }, asOf))
        value = lines.reduce((s, l) => s + l.amountMinor, 0)
      } else if (lk.kind === 'unused_subscription') {
        const occ = state.events.filter((x) => x.recurringRuleId && x.recurringRuleId === linked.recurringRuleId && x.dueDate >= lk.expectedDate && !x.cancelled)
        value = occ.reduce((s, x) => s + remainingOf(state, x), 0)
        lines = occ.map((x) => line({ id: `${lk.id}:${x.id}:CAN`, eventId: x.id, date: effectiveDate(state, x).date, amountMinor: remainingOf(state, x), state: 'conditional', origin: 'reversal', label: `Cancel ${x.label}`, category: x.category, counterpartyId: x.counterpartyId, interventionId: lk.id, district: 'operations' }, asOf))
        if (lk.feeMinor) lines.push(line({ id: `${lk.id}:FEE`, eventId: null, date: lk.expectedDate, amountMinor: -lk.feeMinor, state: 'conditional', origin: 'fee', label: 'Cancellation fee', category: 'fee', counterpartyId: x0(linked), interventionId: lk.id, district: 'operations' }, asOf))
      } else {
        lines = changePathLines(state, linked, cp, cp.options[0], mode, lk.id)
        value = remainingOf(state, linked)
      }
    } else {
      lines = [line({ id: `${lk.id}:REC`, eventId: null, date: lk.expectedDate, amountMinor: lk.amountMinor, state: 'conditional', origin: 'recovery', label: `Recover · ${lk.label}`, category: 'receivable', counterpartyId: lk.counterpartyId, interventionId: lk.id, district: 'recovery' }, asOf)]
      if (lk.feeMinor) lines.push(line({ id: `${lk.id}:FEE`, eventId: null, date: lk.expectedDate, amountMinor: -lk.feeMinor, state: 'conditional', origin: 'fee', label: 'Recovery cost', category: 'fee', counterpartyId: lk.counterpartyId, interventionId: lk.id, district: 'recovery' }, asOf))
    }
    candidates.push({
      id: lk.id,
      code: lk.id,
      kind: lk.kind === 'unused_subscription' || lk.kind === 'renegotiation' ? 'reduce' : 'recover',
      title: lk.label,
      detail: `${cpName(lk.counterpartyId)} · ${lk.kind.replace(/_/g, ' ')}`,
      source: { type: 'leakage', id: lk.id },
      targetEventId: lk.linkedEventId,
      counterpartyId: lk.counterpartyId,
      district: lk.kind === 'unused_subscription' || lk.kind === 'renegotiation' ? 'operations' : 'recovery',
      options: [{ key: lk.id, label: `${lk.label} by ${lk.expectedDate}`, date: lk.expectedDate, costMinor: lk.feeMinor, valueMinor: value, lines }],
      eligibility,
      reasons,
      prerequisites: [lk.kind === 'unbilled' ? 'Issue invoice for delivered work' : lk.kind === 'deposit' ? 'Request contractual deposit' : 'Confirm entitlement with evidence'],
      evidenceIds: lk.evidenceIds,
      disruption: lk.disruption ?? (lk.kind === 'overdue' ? 1 : 0),
      effortHours: lk.effortHours,
      debtMinor: 0,
      conflictsWith: [],
      dependsOn: [],
    })
  }

  if (opts.includeGrowth) {
    for (const s of state.staffing) {
      if (s.status !== 'proposed') continue
      candidates.push({
        id: s.id,
        code: s.id,
        kind: 'hire',
        title: `Hire ${s.role}`,
        detail: `${s.monthlyCostMinor / 100}/month + ${s.oneOffCostMinor / 100} one-off`,
        source: { type: 'staffing', id: s.id },
        counterpartyId: 'employees',
        district: 'payroll',
        options: s.startOptions.map((d) => ({ key: `${s.id}@${d}`, label: `Start ${d}`, date: d, costMinor: 0, valueMinor: Math.max(0, diffDays(evalEnd, d)) * 100, lines: hireLines(s.id, s.role, d, s.monthlyCostMinor, s.oneOffCostMinor, asOf, evalEnd, s.id) })),
        eligibility: 'eligible',
        reasons: ['Proposed hire from the staffing plan; growth intention confirmed in policy.'],
        prerequisites: ['Owner approval of headcount'],
        evidenceIds: s.evidenceIds,
        disruption: 0,
        effortHours: 0,
        debtMinor: 0,
        conflictsWith: [],
        dependsOn: [],
      })
    }
    for (const i of state.investments) {
      if (i.status !== 'proposed') continue
      candidates.push({
        id: i.id,
        code: i.id,
        kind: 'invest',
        title: i.label,
        detail: `Capex ${i.capexMinor / 100}; net ${i.monthlyNetReturnMinor / 100}/month after ${i.returnLagMonths} months`,
        source: { type: 'investment', id: i.id },
        counterpartyId: 'internal',
        district: 'operations',
        options: i.dateOptions.map((d) => ({ key: `${i.id}@${d}`, label: `Open ${d}`, date: d, costMinor: 0, valueMinor: Math.max(0, diffDays(evalEnd, d)) * 100, lines: investLines(i.id, i.label, d, i.capexMinor, i.monthlyNetReturnMinor, i.returnLagMonths, asOf, evalEnd, i.id) })),
        eligibility: 'eligible',
        reasons: ['Proposed investment; growth intention confirmed in policy.'],
        prerequisites: ['Board/owner approval', 'Financing secured where required'],
        evidenceIds: i.evidenceIds,
        disruption: 0,
        effortHours: 0,
        debtMinor: 0,
        conflictsWith: [],
        dependsOn: [],
      })
    }
  }

  // Mutually exclusive: two interventions on the same economic event (e.g. collect early vs. factoring; no duplicate shifts).
  for (const a of candidates)
    for (const b of candidates) if (a !== b && a.targetEventId && a.targetEventId === b.targetEventId && !a.conflictsWith.includes(b.id)) a.conflictsWith.push(b.id)
  candidates.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  return { candidates, exclusions }
}

function x0(e: CashEvent): string {
  return e.counterpartyId
}
