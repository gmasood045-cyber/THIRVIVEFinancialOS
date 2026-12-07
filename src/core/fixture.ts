// Maps the supplied TV-PYC-91-v1 fixture (unchanged JSON) into the canonical twin. Amounts, days, costs and
// interventions are taken verbatim; counterparty names are synthetic labels only.
import type { BusinessState, CashEvent, Category, Evidence, Facility, SourceRecord } from './types.ts'
import { addDays, egp, hashOf } from './util.ts'

export interface FixtureJson {
  id: string
  synthetic: boolean
  source_note: string
  currency: string
  opening_cash_egp: number
  minimum_reserve_egp: number
  start_date: string
  end_date: string
  days: number
  events: { id: string; day: number; date: string; amount_egp: number; kind: string; evidence: string; economic_event_id: string }[]
  interventions: { id: string; name: string; original_event_id: string | null; old_day?: number; new_day: number; cost_egp: number; cost_day?: number; requires: string; draw_egp?: number; repayment_day?: number; repayment_egp?: number; enabled_default?: boolean }[]
  default_eligible: string[]
  ordering: string
  objective_order: string[]
  scenario_isolation: boolean
}

const KIND: Record<string, { category: Category; mandatory: boolean; cp: string; label: string; discretionary?: boolean }> = {
  mandatory_operating: { category: 'operating', mandatory: true, cp: 'ops-vendors', label: 'Operating outflow' },
  payroll: { category: 'payroll', mandatory: true, cp: 'employees', label: 'Payroll' },
  tax: { category: 'tax', mandatory: true, cp: 'tax-authority', label: 'Tax payment' },
  payable: { category: 'payable', mandatory: false, cp: 'supplier-b', label: 'Supplier payable' },
  discretionary: { category: 'discretionary', mandatory: false, cp: 'internal-marketing', label: 'Discretionary spend', discretionary: true },
  receipt: { category: 'receipt', mandatory: false, cp: 'customer-c', label: 'Customer receipt' },
  receivable: { category: 'receivable', mandatory: false, cp: 'customer-a', label: 'Customer A receivable' },
}

export function fixtureToState(f: FixtureJson): BusinessState {
  const asOf = addDays(f.start_date, -1)
  const dayDate = (d: number) => addDays(asOf, d)
  const evidence: Evidence[] = []
  const sources: SourceRecord[] = []
  const events: CashEvent[] = f.events.map((e) => {
    const k = KIND[e.kind] ?? { category: 'other' as Category, mandatory: true, cp: 'ops-vendors', label: e.kind }
    const evId = `EV-${e.id}`
    const srcId = `SRC-${e.id}`
    const rawHash = hashOf(e)
    evidence.push({ id: evId, type: 'fixture', title: `${f.id} · ${e.id}`, provenance: `${f.id} ${e.evidence}`, receivedAt: asOf, freshness: 'current', confidence: 'strong', rawHash, scope: 'owner', sourceId: srcId })
    sources.push({ id: srcId, system: 'fixture', receivedAt: asOf, rawHash, payload: { ...e }, match: 'new', economicEventId: e.economic_event_id, rule: 'fixture economic_event_id' })
    return {
      id: e.economic_event_id,
      category: k.category,
      direction: e.amount_egp >= 0 ? 'in' : 'out',
      counterpartyId: k.cp,
      label: `${k.label} · ${e.id}`,
      reference: e.id,
      amountMinor: egp(Math.abs(e.amount_egp)),
      currency: f.currency,
      dueDate: e.date,
      certainty: 'committed',
      mandatory: k.mandatory,
      discretionary: k.discretionary,
      evidenceIds: [evId],
      sourceIds: [srcId],
      changePaths: [],
    }
  })
  const facilities: Facility[] = []
  for (const iv of f.interventions) {
    const evId = `EV-IV-${iv.id}`
    evidence.push({ id: evId, type: iv.original_event_id ? 'agreement' : 'term_sheet', title: `${iv.id} · ${iv.name}`, provenance: `${f.id} synthetic intervention (assumed eligible for conditional comparison, not executed)`, receivedAt: asOf, freshness: 'current', confidence: 'moderate', rawHash: hashOf(iv), scope: 'owner' })
    if (iv.original_event_id) {
      const e = events.find((x) => x.id === iv.original_event_id)!
      e.changePaths.push({
        id: iv.id,
        kind: (iv.old_day ?? 0) > iv.new_day ? 'accelerate' : 'defer',
        options: [{ key: iv.id, date: dayDate(iv.new_day), feeMinor: egp(iv.cost_egp), label: `${iv.name}: D${iv.old_day} → D${iv.new_day}` }],
        feeDate: iv.cost_day ? dayDate(iv.cost_day) : undefined,
        agreement: iv.id === 'B' ? 'valid' : 'confirmed',
        requires: iv.requires,
        evidenceIds: [evId],
        label: iv.name,
        available: f.default_eligible.includes(iv.id),
      })
    } else {
      facilities.push({
        id: iv.id,
        label: iv.name,
        lenderId: 'synthetic-bank',
        status: 'committed',
        verified: true,
        enabled: !!iv.enabled_default,
        kind: 'fixed',
        drawDate: dayDate(iv.new_day),
        drawMinor: egp(iv.draw_egp ?? 0),
        limitMinor: egp(iv.draw_egp ?? 0),
        repaymentDate: dayDate(iv.repayment_day ?? iv.new_day),
        repaymentMinor: egp(iv.repayment_egp ?? 0),
        termRate: 0,
        feeMinor: 0,
        evidenceIds: [evId],
        requires: iv.requires,
      })
    }
  }
  const end = dayDate(f.days)
  return {
    business: {
      id: 'ws-delta',
      name: 'Delta Creative Agency',
      code: 'DC',
      sector: 'Creative services agency',
      currency: f.currency,
      timezone: 'Africa/Cairo',
      fiscalYearStartMonth: 1,
      asOf,
      horizonDays: f.days,
      openingMinor: egp(f.opening_cash_egp),
      accounts: [{ id: 'ACC-OPS', name: 'Operating account', bank: 'Synthetic Bank', balanceMinor: egp(f.opening_cash_egp), evidenceId: 'EV-OPENING' }],
      synthetic: true,
      fixtureId: f.id,
      note: f.source_note,
      mission: 'protect_cash',
    },
    policy: {
      version: 'POL-1',
      validFrom: asOf,
      reserveMinor: egp(f.minimum_reserve_egp),
      reserveSource: 'confirmed',
      maxSupplierDeferralDays: 21,
      protectCriticalSuppliers: true,
      debtLimitMinor: egp(50000),
      allowFinancing: true,
      maxActionsPerPlan: null,
      effortCapacityHours: null,
      approvers: ['owner'],
      riskTolerance: 'low',
      strategicGoals: ['protect_cash'],
      growthIntent: false,
      robustScenarios: [],
      materialityMinor: egp(1000),
      objectiveOrder: f.objective_order,
    },
    counterparties: [
      { id: 'ops-vendors', name: 'Operating vendors & contractors (synthetic)', kind: 'vendor' },
      { id: 'employees', name: 'Employees', kind: 'employee' },
      { id: 'tax-authority', name: 'Tax authority (synthetic)', kind: 'authority' },
      { id: 'supplier-b', name: 'Supplier B (synthetic)', kind: 'supplier', contact: 'ap@supplier-b.example' },
      { id: 'internal-marketing', name: 'Marketing budget (internal)', kind: 'internal' },
      { id: 'customer-c', name: 'Customer C (synthetic)', kind: 'customer' },
      { id: 'customer-a', name: 'Customer A (synthetic)', kind: 'customer', contact: 'finance@customer-a.example' },
      { id: 'synthetic-bank', name: 'Synthetic Bank facility', kind: 'lender' },
    ],
    events,
    settlements: [],
    // Planning layer for Cash Ahead / Outlook beyond D91: labeled assumptions, never part of TV-PYC-91-v1.
    recurring: [
      { id: 'PA-REV', label: 'Retainer & project revenue (planning assumption)', category: 'sales', direction: 'in', amountMinor: egp(255000), cadence: 'monthly', anchorDate: addDays(end, 10), materializedUntil: end, growthPctYear: 6, certainty: 'expected', mandatory: false, evidenceIds: [], assumption: true, note: 'Owner must confirm. Not part of the fixture.' },
      { id: 'PA-OPS', label: 'Operating run-rate from D7–D35 pattern (assumption)', category: 'operating', direction: 'out', amountMinor: egp(40000), cadence: 'weekly', anchorDate: addDays(end, 3), materializedUntil: end, growthPctYear: 4, certainty: 'committed', mandatory: true, evidenceIds: [], assumption: true },
      { id: 'PA-PAY', label: 'Payroll run-rate (assumption)', category: 'payroll', direction: 'out', amountMinor: egp(35000), cadence: 'monthly', anchorDate: addDays(end, 9), materializedUntil: end, growthPctYear: 8, certainty: 'committed', mandatory: true, evidenceIds: [], assumption: true },
      { id: 'PA-TAX', label: 'Quarterly tax (assumption)', category: 'tax', direction: 'out', amountMinor: egp(20000), cadence: 'quarterly', anchorDate: addDays(end, 9), materializedUntil: end, growthPctYear: 0, certainty: 'committed', mandatory: true, evidenceIds: [], assumption: true },
    ],
    facilities,
    staffing: [],
    investments: [],
    leakage: [],
    evidence: [...evidence, { id: 'EV-OPENING', type: 'fixture', title: 'Opening cash 240,000', provenance: `${f.id} opening_cash_egp`, receivedAt: asOf, freshness: 'current', confidence: 'strong', rawHash: hashOf(f.opening_cash_egp), scope: 'owner' }],
    sources,
    history: [],
    planning: { label: 'Planning assumptions v1 (synthetic, beyond D91 only)', revenueGrowthPctYear: 6, costInflationPctYear: 1, note: 'Assumptions start after the 91-day fixture horizon and cannot change fixture results.' },
  }
}
