// Reproducible synthetic business datasets for the six missions (no randomness; every value is explicit).
// Recurring rules are materialized as explicit dated events inside the 13-week horizon and continue as rules
// beyond it (materializedUntil prevents double counting). History is back-solved so replay ends at opening cash.
import { ruleOccurrences } from './cash.ts'
import type { BusinessState, CashEvent, Category, Certainty, ChangePath, Counterparty, Facility, Investment, LeakageItem, MissionId, Policy, RecurringRule, StaffingPlan } from './types.ts'
import { addDays, egp, hashOf } from './util.ts'

const ASOF = '2027-01-03'

interface Meta {
  id: string
  name: string
  code: string
  sector: string
  opening: number
  reserve: number
  mission: MissionId
  note: string
  policy?: Partial<Policy>
}

function scaffold(m: Meta, counterparties: Counterparty[]): BusinessState {
  return {
    business: { id: m.id, name: m.name, code: m.code, sector: m.sector, currency: 'EGP', timezone: 'Africa/Cairo', fiscalYearStartMonth: 1, asOf: ASOF, horizonDays: 91, openingMinor: egp(m.opening), accounts: [{ id: `ACC-${m.code}`, name: 'Operating account', bank: 'Synthetic Bank', balanceMinor: egp(m.opening), evidenceId: `EV-${m.code}-OPEN` }], synthetic: true, note: m.note, mission: m.mission },
    policy: { version: 'POL-1', validFrom: ASOF, reserveMinor: egp(m.reserve), reserveSource: 'confirmed', maxSupplierDeferralDays: 30, protectCriticalSuppliers: true, debtLimitMinor: egp(0), allowFinancing: false, maxActionsPerPlan: null, effortCapacityHours: null, approvers: ['owner'], riskTolerance: 'medium', strategicGoals: [], growthIntent: false, robustScenarios: [], materialityMinor: egp(1000), objectiveOrder: ['minimize_max_negative_cash', 'minimize_max_reserve_shortfall', 'minimize_economic_cost', 'minimize_action_count', 'stable_id_tie_break'], ...m.policy },
    counterparties: [...counterparties, { id: 'employees', name: 'Employees', kind: 'employee' }, { id: 'tax-authority', name: 'Egyptian Tax Authority (synthetic)', kind: 'authority' }, { id: 'internal', name: 'Internal budget', kind: 'internal' }, { id: 'customers-retail', name: 'Retail customers', kind: 'customer' }],
    events: [],
    settlements: [],
    recurring: [],
    facilities: [],
    staffing: [],
    investments: [],
    leakage: [],
    evidence: [{ id: `EV-${m.code}-OPEN`, type: 'bank', title: `Opening balance ${m.opening}`, provenance: 'Synthetic bank statement', receivedAt: ASOF, freshness: 'current', confidence: 'strong', rawHash: hashOf(m), scope: 'owner' }],
    sources: [],
    history: [],
    planning: { label: 'Planning assumptions v1', revenueGrowthPctYear: 5, costInflationPctYear: 2, note: 'Synthetic planning assumptions; edit in Workspace.' },
  }
}

interface RuleSpec {
  id: string
  label: string
  category: Category
  dir: 'in' | 'out'
  amount: number
  cadence: RecurringRule['cadence']
  anchor: string
  certainty?: Certainty
  mandatory?: boolean
  discretionary?: boolean
  cp: string
  growth?: number
  seasonality?: number[]
  paths?: (date: string, k: number) => ChangePath[]
  stale?: boolean
}

function rule(s: BusinessState, r: RuleSpec) {
  const end = addDays(ASOF, s.business.horizonDays)
  const evId = `EV-${r.id}`
  s.evidence.push({ id: evId, type: r.category === 'payroll' ? 'ledger' : r.dir === 'in' ? 'contract' : 'invoice', title: r.label, provenance: 'Synthetic ledger / contract register', receivedAt: r.stale ? '2026-10-15' : ASOF, freshness: r.stale ? 'stale' : 'current', confidence: r.certainty === 'expected' ? 'moderate' : 'strong', rawHash: hashOf(r.id), scope: 'owner' })
  const rr: RecurringRule = { id: r.id, label: r.label, category: r.category, direction: r.dir, amountMinor: egp(r.amount), cadence: r.cadence, anchorDate: r.anchor, materializedUntil: end, growthPctYear: r.growth ?? 0, seasonality: r.seasonality, certainty: r.certainty ?? 'committed', mandatory: !!r.mandatory, discretionary: r.discretionary, counterpartyId: r.cp, evidenceIds: [evId] }
  s.recurring.push(rr)
  const occ = ruleOccurrences({ ...rr, materializedUntil: ASOF }, addDays(ASOF, 1), end, ASOF)
  occ.forEach((o, k) => {
    const id = `${r.id}-${o.date.slice(5).replace('-', '')}`
    const src = `SRC-${id}`
    s.sources.push({ id: src, system: 'generator', receivedAt: ASOF, rawHash: hashOf([id, o]), payload: { id, date: o.date, amount_egp: (r.dir === 'in' ? 1 : -1) * (o.amountMinor / 100) }, match: 'new', economicEventId: id, rule: `Rule ${r.id} occurrence` })
    const e: CashEvent = { id, category: r.category, direction: r.dir, counterpartyId: r.cp, label: r.label, reference: id, amountMinor: o.amountMinor, currency: 'EGP', dueDate: o.date, certainty: r.certainty ?? 'committed', mandatory: !!r.mandatory, discretionary: r.discretionary, evidenceIds: [evId], sourceIds: [src], changePaths: r.paths ? r.paths(o.date, k) : [], recurringRuleId: r.id }
    s.events.push(e)
  })
}

function event(s: BusinessState, e: Partial<CashEvent> & Pick<CashEvent, 'id' | 'category' | 'direction' | 'counterpartyId' | 'label' | 'dueDate'> & { amount: number }) {
  const evId = `EV-${e.id}`
  s.evidence.push({ id: evId, type: e.direction === 'in' ? 'invoice' : 'invoice', title: e.label, provenance: 'Synthetic invoice register', receivedAt: ASOF, freshness: 'current', confidence: e.certainty === 'uncertain' ? 'weak' : e.certainty === 'expected' ? 'moderate' : 'strong', rawHash: hashOf(e.id), scope: 'owner' })
  const { amount, ...rest } = e
  s.events.push({ reference: e.id, currency: 'EGP', certainty: 'committed', mandatory: false, evidenceIds: [evId], sourceIds: [], changePaths: [], ...rest, amountMinor: egp(amount) })
}

function leak(s: BusinessState, l: Omit<LeakageItem, 'amountMinor' | 'feeMinor' | 'evidenceIds'> & { amount: number; fee?: number }) {
  const evId = `EV-${l.id}`
  s.evidence.push({ id: evId, type: 'document', title: l.label, provenance: 'Synthetic leakage scan (contracts × invoices × bank)', receivedAt: ASOF, freshness: 'current', confidence: l.confidence, rawHash: hashOf(l.id), scope: 'finance' })
  const { amount, fee, ...rest } = l
  s.leakage.push({ ...rest, amountMinor: egp(amount), feeMinor: egp(fee ?? 0), evidenceIds: [evId] })
}

/** Back-solve daily history so that replay of past actuals ends exactly at the opening balance. */
function history(s: BusinessState, days: number, factor: (d: string) => number = () => 1) {
  const out: BusinessState['history'] = []
  let closing = s.business.openingMinor
  for (let k = 0; k < days; k++) {
    const date = addDays(ASOF, -k)
    const lines: BusinessState['history'][number]['lines'] = []
    for (const r of s.recurring) {
      if (r.assumption) continue
      for (const o of ruleOccurrences({ ...r, anchorDate: r.cadence === 'weekly' ? addDays(r.anchorDate, -7 * 60) : addDays(r.anchorDate, -730), materializedUntil: '1900-01-01', growthPctYear: 0 }, date, date, '1900-01-01'))
        if (r.certainty === 'committed') lines.push({ label: r.label, amountMinor: (r.direction === 'in' ? 1 : -1) * Math.round(o.amountMinor * (r.direction === 'in' ? factor(date) : 1)), category: r.category, counterpartyId: r.counterpartyId ?? 'internal' })
    }
    const inflow = lines.filter((l) => l.amountMinor > 0).reduce((a, l) => a + l.amountMinor, 0)
    const outflow = -lines.filter((l) => l.amountMinor < 0).reduce((a, l) => a + l.amountMinor, 0)
    out.unshift({ date, inflowMinor: inflow, outflowMinor: outflow, closingMinor: closing, lines })
    closing = closing - inflow + outflow
  }
  s.history = out
}

const defer = (id: string, label: string, days: number, feePct: number, amount: number, agreement: ChangePath['agreement'] = 'offered') => (date: string): ChangePath[] => [
  { id, kind: 'defer', options: [{ key: id, date: addDays(date, days), feeMinor: egp(Math.round(amount * feePct)) }], agreement, requires: 'Supplier offered extended terms in writing', evidenceIds: [], label: `${label} +${days} days`, available: true, disruption: 2 },
]

// ---------------------------------------------------------------- 2 · Recover Lost Revenue
export function cairoClinic(): BusinessState {
  const s = scaffold(
    { id: 'ws-clinic', name: 'Cairo Clinic Group', code: 'CC', sector: 'Outpatient clinics (3 branches)', opening: 410000, reserve: 120000, mission: 'recover_revenue', note: 'Synthetic dataset for the Recover Lost Revenue mission.', policy: { effortCapacityHours: 12, recoveryTargetMinor: egp(100000) } },
    [
      { id: 'patients', name: 'Patients & insurers', kind: 'customer' },
      { id: 'nile-petroleum', name: 'Nile Petroleum (corporate plan)', kind: 'customer', contact: 'ap@nilepetroleum.example', avgDaysLate: 21 },
      { id: 'axa', name: 'AXA Health (synthetic)', kind: 'customer', contact: 'claims@axa.example' },
      { id: 'medsupply', name: 'MedSupply Egypt', kind: 'supplier', contact: 'ar@medsupply.example' },
      { id: 'landlord', name: 'Heliopolis Properties', kind: 'landlord' },
      { id: 'pacs', name: 'Legacy PACS vendor', kind: 'vendor' },
      { id: 'saas', name: 'Clinic software vendors', kind: 'vendor' },
    ],
  )
  rule(s, { id: 'CC-PAT', label: 'Patient & insurance receipts', category: 'sales', dir: 'in', amount: 92000, cadence: 'weekly', anchor: '2027-01-06', cp: 'patients', growth: 6 })
  rule(s, { id: 'CC-PAY', label: 'Payroll', category: 'payroll', dir: 'out', amount: 180000, cadence: 'monthly', anchor: '2027-01-25', mandatory: true, cp: 'employees', growth: 8 })
  rule(s, { id: 'CC-RENT', label: 'Branch rent', category: 'rent', dir: 'out', amount: 60000, cadence: 'monthly', anchor: '2027-01-05', mandatory: true, cp: 'landlord' })
  rule(s, { id: 'CC-SUP', label: 'Medical supplies', category: 'payable', dir: 'out', amount: 75000, cadence: 'monthly', anchor: '2027-01-15', cp: 'medsupply', growth: 5 })
  rule(s, { id: 'CC-SAAS', label: 'Clinic software subscriptions', category: 'subscription', dir: 'out', amount: 14000, cadence: 'monthly', anchor: '2027-01-10', cp: 'saas' })
  rule(s, { id: 'CC-PACS', label: 'Legacy PACS imaging licence', category: 'subscription', dir: 'out', amount: 6500, cadence: 'monthly', anchor: '2027-01-12', cp: 'pacs' })
  rule(s, { id: 'CC-TAX', label: 'Quarterly tax', category: 'tax', dir: 'out', amount: 45000, cadence: 'quarterly', anchor: '2027-01-28', mandatory: true, cp: 'tax-authority' })
  event(s, { id: 'INV-C-2210', category: 'receivable', direction: 'in', counterpartyId: 'nile-petroleum', label: 'Nile Petroleum corporate plan · Nov', dueDate: '2026-11-29', amount: 48000, certainty: 'expected' })
  event(s, { id: 'CLM-AXA-12', category: 'receivable', direction: 'in', counterpartyId: 'axa', label: 'AXA claims batch · Dec', dueDate: '2027-01-20', amount: 36000, certainty: 'expected' })
  leak(s, { id: 'R1', kind: 'unbilled', counterpartyId: 'axa', label: 'Unsubmitted insurance claims (Dec procedures)', amount: 64000, expectedDate: '2027-02-05', confidence: 'strong', status: 'qualified', effortHours: 6 })
  leak(s, { id: 'R2', kind: 'deposit', counterpartyId: 'patients', label: 'Surgery deposits not requested', amount: 22000, expectedDate: '2027-01-20', confidence: 'moderate', status: 'qualified', effortHours: 3 })
  leak(s, { id: 'R3', kind: 'overdue', counterpartyId: 'nile-petroleum', label: 'Collect overdue Nile Petroleum invoice', amount: 48000, expectedDate: '2027-01-24', confidence: 'strong', status: 'qualified', effortHours: 4, linkedEventId: 'INV-C-2210' })
  leak(s, { id: 'R4', kind: 'underbilled', counterpartyId: 'patients', label: 'Lab tests billed at old tariff', amount: 9500, expectedDate: '2027-02-20', confidence: 'weak', status: 'needs_evidence', effortHours: 3 })
  leak(s, { id: 'R5', kind: 'duplicate_payment', counterpartyId: 'medsupply', label: 'Duplicate payment to MedSupply (refund)', amount: 12400, expectedDate: '2027-02-10', confidence: 'moderate', status: 'qualified', effortHours: 2 })
  leak(s, { id: 'R6', kind: 'price_increase_missed', counterpartyId: 'nile-petroleum', label: 'Corporate price increase not applied', amount: 18000, expectedDate: '2027-03-01', confidence: 'moderate', status: 'needs_evidence', effortHours: 2 })
  leak(s, { id: 'R7', kind: 'unused_subscription', counterpartyId: 'pacs', label: 'Cancel unused legacy PACS licence', amount: 6500, expectedDate: '2027-02-12', confidence: 'strong', status: 'qualified', effortHours: 1, fee: 2000, linkedEventId: s.events.find((e) => e.recurringRuleId === 'CC-PACS')!.id })
  history(s, 56)
  return s
}

// ---------------------------------------------------------------- 3 · Optimize Business Expenses
export function nileDistribution(): BusinessState {
  const s = scaffold(
    { id: 'ws-nile', name: 'Nile Distribution', code: 'ND', sector: 'FMCG distribution', opening: 690000, reserve: 200000, mission: 'optimize_expenses', note: 'Synthetic dataset for the Optimize Business Expenses mission.', policy: { strategicGoals: ['reduce_costs'], savingsTargetMinor: egp(60000) } },
    [
      { id: 'retailers', name: 'Retail chains', kind: 'customer' },
      { id: 'brands', name: 'Brand principals', kind: 'supplier', critical: true },
      { id: 'fuelco', name: 'FleetFuel cards', kind: 'supplier', contact: 'accounts@fleetfuel.example' },
      { id: 'staffing', name: 'TempWork agency', kind: 'supplier' },
      { id: 'warehouse', name: '6th October Logistics Park', kind: 'landlord' },
      { id: 'crm', name: 'CRM vendor', kind: 'vendor' },
      { id: 'analytics', name: 'Analytics vendor', kind: 'vendor' },
    ],
  )
  rule(s, { id: 'ND-SALES', label: 'Retailer collections', category: 'sales', dir: 'in', amount: 252000, cadence: 'weekly', anchor: '2027-01-07', cp: 'retailers', growth: 7 })
  rule(s, { id: 'ND-PURCH', label: 'Brand purchases', category: 'payable', dir: 'out', amount: 150000, cadence: 'weekly', anchor: '2027-01-08', cp: 'brands', growth: 7 })
  rule(s, { id: 'ND-PAY', label: 'Payroll', category: 'payroll', dir: 'out', amount: 160000, cadence: 'monthly', anchor: '2027-01-26', mandatory: true, cp: 'employees' })
  rule(s, { id: 'ND-RENT', label: 'Warehouse rent', category: 'rent', dir: 'out', amount: 85000, cadence: 'monthly', anchor: '2027-01-05', mandatory: true, cp: 'warehouse' })
  rule(s, { id: 'ND-FUEL', label: 'Fleet fuel', category: 'operating', dir: 'out', amount: 18000, cadence: 'weekly', anchor: '2027-01-04', cp: 'fuelco' })
  rule(s, { id: 'ND-TEMP', label: 'Temporary labour', category: 'operating', dir: 'out', amount: 11000, cadence: 'weekly', anchor: '2027-01-09', cp: 'staffing' })
  rule(s, { id: 'ND-CRM', label: 'Duplicate CRM seat pack', category: 'subscription', dir: 'out', amount: 7500, cadence: 'monthly', anchor: '2027-01-20', cp: 'crm' })
  rule(s, { id: 'ND-ANA', label: 'Analytics suite', category: 'subscription', dir: 'out', amount: 12000, cadence: 'monthly', anchor: '2027-01-18', cp: 'analytics' })
  rule(s, { id: 'ND-MKT', label: 'Trade marketing', category: 'discretionary', dir: 'out', amount: 30000, cadence: 'monthly', anchor: '2027-01-15', discretionary: true, cp: 'internal' })
  rule(s, { id: 'ND-TAX', label: 'Quarterly tax', category: 'tax', dir: 'out', amount: 70000, cadence: 'quarterly', anchor: '2027-01-28', mandatory: true, cp: 'tax-authority' })
  const first = (r: string) => s.events.find((e) => e.recurringRuleId === r)!.id
  leak(s, { id: 'X1', kind: 'unused_subscription', counterpartyId: 'crm', label: 'Cancel duplicate CRM seat pack', amount: 7500, expectedDate: '2027-01-15', confidence: 'strong', status: 'qualified', effortHours: 1, linkedEventId: first('ND-CRM'), disruption: 0 })
  leak(s, { id: 'X2', kind: 'renegotiation', counterpartyId: 'fuelco', label: 'Accept FleetFuel 8% volume rebate', amount: 18000, expectedDate: '2027-01-10', confidence: 'moderate', status: 'qualified', effortHours: 2, linkedEventId: first('ND-FUEL'), reductionPct: 0.08, disruption: 1 })
  leak(s, { id: 'X3', kind: 'renegotiation', counterpartyId: 'staffing', label: 'Reduce temporary labour 30% (route consolidation)', amount: 11000, expectedDate: '2027-01-09', confidence: 'moderate', status: 'qualified', effortHours: 3, linkedEventId: first('ND-TEMP'), reductionPct: 0.3, disruption: 2 })
  leak(s, { id: 'X4', kind: 'unused_subscription', counterpartyId: 'analytics', label: 'Cancel analytics suite (used by sales)', amount: 12000, expectedDate: '2027-01-15', confidence: 'moderate', status: 'qualified', effortHours: 1, linkedEventId: first('ND-ANA'), disruption: 2 })
  leak(s, { id: 'X5', kind: 'renegotiation', counterpartyId: 'warehouse', label: 'Warehouse rent −5% (landlord not yet agreed)', amount: 85000, expectedDate: '2027-02-05', confidence: 'weak', status: 'needs_evidence', effortHours: 4, linkedEventId: first('ND-RENT'), reductionPct: 0.05, disruption: 1 })
  history(s, 56)
  return s
}

// ---------------------------------------------------------------- 4 · Can We Afford to Hire?
export function pyramidSoftware(): BusinessState {
  const s = scaffold(
    { id: 'ws-pyramid', name: 'Pyramid Software House', code: 'PS', sector: 'IT services (42 staff)', opening: 1150000, reserve: 350000, mission: 'afford_hire', note: 'Synthetic dataset for the Can We Afford to Hire? mission.', policy: { growthIntent: true, strategicGoals: ['grow_delivery_capacity'] } },
    [
      { id: 'retainer-clients', name: 'Retainer clients', kind: 'customer' },
      { id: 'project-clients', name: 'Project clients', kind: 'customer' },
      { id: 'office', name: 'Smart Village offices', kind: 'landlord' },
      { id: 'cloud', name: 'Cloud & tooling', kind: 'vendor' },
    ],
  )
  rule(s, { id: 'PS-RET', label: 'Retainer revenue', category: 'sales', dir: 'in', amount: 770000, cadence: 'monthly', anchor: '2027-01-28', cp: 'retainer-clients', growth: 5 })
  rule(s, { id: 'PS-PRJ', label: 'Project milestones (pipeline)', category: 'receivable', dir: 'in', amount: 120000, cadence: 'monthly', anchor: '2027-02-15', certainty: 'expected', cp: 'project-clients' })
  rule(s, { id: 'PS-PAY', label: 'Payroll', category: 'payroll', dir: 'out', amount: 520000, cadence: 'monthly', anchor: '2027-01-26', mandatory: true, cp: 'employees', growth: 6 })
  rule(s, { id: 'PS-RENT', label: 'Office rent', category: 'rent', dir: 'out', amount: 70000, cadence: 'monthly', anchor: '2027-01-05', mandatory: true, cp: 'office' })
  rule(s, { id: 'PS-CLOUD', label: 'Cloud & tools', category: 'subscription', dir: 'out', amount: 45000, cadence: 'monthly', anchor: '2027-01-10', cp: 'cloud', growth: 10 })
  rule(s, { id: 'PS-TAX', label: 'Quarterly tax', category: 'tax', dir: 'out', amount: 110000, cadence: 'quarterly', anchor: '2027-01-28', mandatory: true, cp: 'tax-authority' })
  const opts = ['2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01']
  const hires: StaffingPlan[] = [
    { id: 'H1', role: 'Senior engineer #1', monthlyCostMinor: egp(95000), oneOffCostMinor: egp(40000), startOptions: opts, status: 'proposed', evidenceIds: [] },
    { id: 'H2', role: 'Senior engineer #2', monthlyCostMinor: egp(95000), oneOffCostMinor: egp(40000), startOptions: opts, status: 'proposed', evidenceIds: [] },
    { id: 'H3', role: 'Product designer', monthlyCostMinor: egp(70000), oneOffCostMinor: egp(25000), startOptions: ['2027-03-01', '2027-05-01', '2027-07-01'], status: 'proposed', evidenceIds: [] },
  ]
  s.staffing = hires
  history(s, 56)
  return s
}

// ---------------------------------------------------------------- 5 · Prepare for Expansion
export function alexandriaCoffee(): BusinessState {
  const season = [0.9, 0.9, 0.95, 0.85, 1.0, 1.1, 1.25, 1.3, 1.1, 1.0, 0.95, 1.05]
  const s = scaffold(
    { id: 'ws-alex', name: 'Alexandria Coffee Roasters', code: 'AC', sector: 'Specialty café chain + roastery', opening: 620000, reserve: 150000, mission: 'prepare_expansion', note: 'Synthetic dataset for the Prepare for Expansion mission.', policy: { growthIntent: true, allowFinancing: true, debtLimitMinor: egp(400000), strategicGoals: ['open_third_branch'] } },
    [
      { id: 'guests', name: 'Café guests', kind: 'customer' },
      { id: 'importer', name: 'Green coffee importer', kind: 'supplier', critical: true },
      { id: 'landlords', name: 'Branch landlords', kind: 'landlord' },
      { id: 'leaseco', name: 'EquipLease Egypt', kind: 'lender' },
      { id: 'bank', name: 'Commercial bank (term sheet)', kind: 'lender' },
      { id: 'owner', name: 'Owners', kind: 'owner' },
    ],
  )
  rule(s, { id: 'AC-SALES', label: 'Café & wholesale sales', category: 'sales', dir: 'in', amount: 118000, cadence: 'weekly', anchor: '2027-01-04', cp: 'guests', growth: 8, seasonality: season })
  rule(s, { id: 'AC-PAY', label: 'Payroll', category: 'payroll', dir: 'out', amount: 210000, cadence: 'monthly', anchor: '2027-01-27', mandatory: true, cp: 'employees', growth: 7 })
  rule(s, { id: 'AC-RENT', label: 'Branch rent', category: 'rent', dir: 'out', amount: 95000, cadence: 'monthly', anchor: '2027-01-05', mandatory: true, cp: 'landlords' })
  rule(s, { id: 'AC-BEANS', label: 'Green coffee purchases', category: 'payable', dir: 'out', amount: 140000, cadence: 'monthly', anchor: '2027-01-18', cp: 'importer', growth: 6 })
  rule(s, { id: 'AC-UTIL', label: 'Utilities', category: 'operating', dir: 'out', amount: 22000, cadence: 'monthly', anchor: '2027-01-12', mandatory: true, cp: 'internal' })
  rule(s, { id: 'AC-TAX', label: 'Quarterly tax', category: 'tax', dir: 'out', amount: 60000, cadence: 'quarterly', anchor: '2027-01-28', mandatory: true, cp: 'tax-authority' })
  event(s, { id: 'EQ-OWNER', category: 'financing', direction: 'in', counterpartyId: 'owner', label: 'Owner capital injection (signed)', dueDate: '2027-03-15', amount: 200000 })
  const inv: Investment = { id: 'E1', label: 'Third branch (Smouha)', capexMinor: egp(900000), dateOptions: ['2027-04-01', '2027-06-01', '2027-09-01'], monthlyNetReturnMinor: egp(55000), returnLagMonths: 3, status: 'proposed', evidenceIds: [] }
  s.investments = [inv]
  const lease: Facility = { id: 'F1', label: 'Equipment lease line', lenderId: 'leaseco', status: 'committed', verified: true, enabled: true, kind: 'revolving', drawDate: '2027-04-01', drawMinor: 0, limitMinor: egp(300000), repaymentDate: '2028-10-01', repaymentMinor: 0, termRate: 0.09, feeMinor: egp(4500), evidenceIds: [], requires: 'Signed lease agreement; equipment as collateral' }
  const loan: Facility = { id: 'F2', label: 'Bank term loan', lenderId: 'bank', status: 'term_sheet', verified: false, enabled: true, kind: 'revolving', drawDate: '2027-04-01', drawMinor: 0, limitMinor: egp(600000), repaymentDate: '2028-12-01', repaymentMinor: 0, termRate: 0.27, feeMinor: egp(9000), evidenceIds: [], requires: 'Credit committee approval (not yet obtained)' }
  s.facilities = [lease, loan]
  history(s, 56)
  return s
}

// ---------------------------------------------------------------- 6 · Survive a Revenue Decline
export function redSeaTravel(): BusinessState {
  const s = scaffold(
    { id: 'ws-redsea', name: 'Red Sea Travel Agency', code: 'RS', sector: 'Inbound tourism agency', opening: 380000, reserve: 100000, mission: 'survive_decline', note: 'Synthetic dataset for the Survive a Revenue Decline mission (bookings −30% vs. last season).', policy: { allowFinancing: true, debtLimitMinor: egp(150000) } },
    [
      { id: 'bookings', name: 'Direct bookings', kind: 'customer' },
      { id: 'tour-ops', name: 'European tour operators', kind: 'customer', avgDaysLate: 14 },
      { id: 'hotels', name: 'Partner hotels', kind: 'supplier', contact: 'reservations@partnerhotels.example' },
      { id: 'airline', name: 'Charter airline', kind: 'supplier', critical: true },
      { id: 'office', name: 'Hurghada office', kind: 'landlord' },
      { id: 'od-bank', name: 'Overdraft (Synthetic Bank)', kind: 'lender' },
      { id: 'saas', name: 'Booking engine vendors', kind: 'vendor' },
    ],
  )
  rule(s, { id: 'RS-BOOK', label: 'Booking receipts (−30% YoY)', category: 'sales', dir: 'in', amount: 56000, cadence: 'weekly', anchor: '2027-01-06', cp: 'bookings' })
  rule(s, { id: 'RS-TO', label: 'Tour-operator settlements', category: 'receivable', dir: 'in', amount: 15000, cadence: 'weekly', anchor: '2027-01-08', certainty: 'expected', cp: 'tour-ops' })
  rule(s, { id: 'RS-PAY', label: 'Payroll', category: 'payroll', dir: 'out', amount: 140000, cadence: 'monthly', anchor: '2027-01-25', mandatory: true, cp: 'employees' })
  rule(s, { id: 'RS-RENT', label: 'Office rent', category: 'rent', dir: 'out', amount: 45000, cadence: 'monthly', anchor: '2027-01-05', mandatory: true, cp: 'office' })
  rule(s, { id: 'RS-HOT', label: 'Partner hotel payables', category: 'payable', dir: 'out', amount: 95000, cadence: 'monthly', anchor: '2027-01-20', cp: 'hotels', paths: (d) => defer(`P-${d.slice(5, 7)}`, `Defer hotel payable ${d}`, 30, 0.015, 95000)(d) })
  rule(s, { id: 'RS-AIR', label: 'Charter airline seats', category: 'payable', dir: 'out', amount: 40000, cadence: 'monthly', anchor: '2027-01-14', cp: 'airline', paths: (d) => defer(`AIR-${d.slice(5, 7)}`, `Defer airline ${d}`, 21, 0.02, 40000)(d) })
  rule(s, { id: 'RS-MKT', label: 'Digital marketing', category: 'discretionary', dir: 'out', amount: 25000, cadence: 'monthly', anchor: '2027-01-12', discretionary: true, cp: 'internal' })
  rule(s, { id: 'RS-SAAS', label: 'Booking engine subscriptions', category: 'subscription', dir: 'out', amount: 9000, cadence: 'monthly', anchor: '2027-01-10', cp: 'saas' })
  rule(s, { id: 'RS-TAX', label: 'Quarterly tax', category: 'tax', dir: 'out', amount: 35000, cadence: 'quarterly', anchor: '2027-01-28', mandatory: true, cp: 'tax-authority' })
  leak(s, { id: 'R1', kind: 'deposit', counterpartyId: 'bookings', label: 'Group-booking deposits not requested', amount: 28000, expectedDate: '2027-01-25', confidence: 'strong', status: 'qualified', effortHours: 2 })
  s.facilities = [{ id: 'OD', label: 'Overdraft bridge', lenderId: 'od-bank', status: 'committed', verified: true, enabled: true, kind: 'revolving', drawDate: '2027-02-15', drawMinor: 0, limitMinor: egp(150000), repaymentDate: '2027-03-31', repaymentMinor: 0, termRate: 0.03, feeMinor: egp(1500), evidenceIds: [], requires: 'Committed overdraft letter on file' }]
  history(s, 56, (d) => (d < '2026-12-01' ? 1.43 : 1.15))
  return s
}

export const DATASETS: { id: string; build: () => BusinessState }[] = [
  { id: 'ws-clinic', build: cairoClinic },
  { id: 'ws-nile', build: nileDistribution },
  { id: 'ws-pyramid', build: pyramidSoftware },
  { id: 'ws-alex', build: alexandriaCoffee },
  { id: 'ws-redsea', build: redSeaTravel },
]
