// THIRVIVE CORE — canonical Financial Digital Twin types.
// Money is integer minor units (piastres; 1 EGP = 100) everywhere inside CORE.
// Core modules import with explicit `.ts` extensions so they run in Node (--experimental-strip-types) and Vite.

export type Minor = number
export type ISODate = string
export type Direction = 'in' | 'out'
/** Evidence tier of a scheduled (not yet settled) event. */
export type Certainty = 'committed' | 'expected' | 'uncertain'
/** Visible data states. Actual ≠ committed ≠ expected ≠ conditional ≠ scenario (spec A08). */
export type CashState = 'actual' | 'committed' | 'expected' | 'uncertain' | 'conditional' | 'scenario'
export type PathMode = 'safety' | 'expected'
export type Category =
  | 'receivable'
  | 'receipt'
  | 'sales'
  | 'payable'
  | 'payroll'
  | 'tax'
  | 'rent'
  | 'subscription'
  | 'operating'
  | 'discretionary'
  | 'loan_repayment'
  | 'financing'
  | 'capex'
  | 'investment_return'
  | 'fee'
  | 'other'

export type DistrictId = 'core' | 'customers' | 'suppliers' | 'operations' | 'payroll' | 'funding' | 'recovery' | 'evidence' | 'depot' | 'hq' | 'lab'

export interface Counterparty {
  id: string
  name: string
  kind: 'customer' | 'supplier' | 'employee' | 'authority' | 'lender' | 'landlord' | 'vendor' | 'internal' | 'owner'
  critical?: boolean
  contact?: string
  avgDaysLate?: number
}

export type EvidenceType = 'bank' | 'invoice' | 'contract' | 'agreement' | 'email' | 'owner_confirmation' | 'ledger' | 'import' | 'fixture' | 'assumption' | 'document' | 'term_sheet'

export interface Evidence {
  id: string
  type: EvidenceType
  title: string
  provenance: string
  receivedAt: ISODate
  freshness: 'current' | 'stale' | 'expired'
  confidence: 'strong' | 'moderate' | 'weak'
  rawHash: string
  scope: 'owner' | 'finance' | 'squad'
  sourceId?: string
  note?: string
}

export type SourceSystem = 'fixture' | 'manual' | 'csv' | 'xlsx' | 'bank_feed' | 'crm' | 'accounting' | 'invoice_register' | 'payment_gateway' | 'document' | 'generator'

/** Immutable raw record as received. Many source records may describe one economic event. */
export interface SourceRecord {
  id: string
  system: SourceSystem
  receivedAt: ISODate
  rawHash: string
  payload: Record<string, string | number | boolean | null>
  match: 'new' | 'merged' | 'review' | 'rejected'
  economicEventId: string | null
  rule: string
}

export interface DateOption {
  key: string
  date: ISODate
  feeMinor: Minor
  label?: string
}

/** A legitimate, evidence-backed way to change an event (input to N04 intervention discovery). */
export interface ChangePath {
  id: string
  kind: 'accelerate' | 'defer' | 'reduce' | 'cancel'
  options: DateOption[]
  reductionMinor?: Minor
  feeDate?: ISODate
  agreement: 'confirmed' | 'valid' | 'offered' | 'requested' | 'none'
  requires: string
  evidenceIds: string[]
  label: string
  available: boolean
  disruption?: number
}

/** Canonical economic event (receivable, payable, obligation...). Counted once, whatever its source representations. */
export interface CashEvent {
  id: string
  category: Category
  direction: Direction
  counterpartyId: string
  label: string
  reference?: string
  amountMinor: Minor
  currency: string
  dueDate: ISODate
  issuedDate?: ISODate
  certainty: Certainty
  mandatory: boolean
  discretionary?: boolean
  evidenceIds: string[]
  sourceIds: string[]
  changePaths: ChangePath[]
  recurringRuleId?: string
  cancelled?: boolean
  synthetic?: boolean
}

export interface Settlement {
  id: string
  eventId: string
  date: ISODate
  amountMinor: Minor
  bankTxnId: string
  evidenceId: string
  recordedAt: string
  method: 'bank_feed' | 'manual' | 'synthetic'
  note?: string
}

export interface RecurringRule {
  id: string
  label: string
  category: Category
  direction: Direction
  amountMinor: Minor
  cadence: 'weekly' | 'monthly' | 'quarterly' | 'annual'
  anchorDate: ISODate
  endDate?: ISODate
  /** Occurrences on or before this date are already explicit events (avoids double counting). */
  materializedUntil: ISODate
  growthPctYear: number
  seasonality?: number[]
  certainty: Certainty
  mandatory: boolean
  discretionary?: boolean
  counterpartyId?: string
  evidenceIds: string[]
  assumption?: boolean
  note?: string
}

export interface Facility {
  id: string
  label: string
  lenderId: string
  status: 'hypothetical' | 'discussion' | 'term_sheet' | 'committed' | 'received'
  verified: boolean
  /** Optional financing is disabled until the owner explicitly enables it. */
  enabled: boolean
  kind: 'fixed' | 'revolving'
  drawDate: ISODate
  drawMinor: Minor
  limitMinor: Minor
  repaymentDate: ISODate
  repaymentMinor: Minor
  /** Flat interest for the term (revolving facilities), e.g. 0.035 = 3.5% of the drawn amount. */
  termRate: number
  feeMinor: Minor
  evidenceIds: string[]
  requires: string
}

export interface StaffingPlan {
  id: string
  role: string
  monthlyCostMinor: Minor
  oneOffCostMinor: Minor
  startOptions: ISODate[]
  status: 'proposed' | 'approved' | 'hired'
  evidenceIds: string[]
  revenueLinkMinor?: Minor
}

export interface Investment {
  id: string
  label: string
  capexMinor: Minor
  dateOptions: ISODate[]
  monthlyNetReturnMinor: Minor
  returnLagMonths: number
  status: 'proposed' | 'approved'
  evidenceIds: string[]
}

export interface LeakageItem {
  id: string
  kind: 'unbilled' | 'deposit' | 'overdue' | 'underbilled' | 'duplicate_payment' | 'unused_subscription' | 'price_increase_missed' | 'renegotiation'
  counterpartyId: string
  label: string
  amountMinor: Minor
  expectedDate: ISODate
  evidenceIds: string[]
  confidence: 'strong' | 'moderate' | 'weak'
  status: 'open' | 'qualified' | 'needs_evidence' | 'rejected' | 'recovered'
  linkedEventId?: string
  effortHours: number
  feeMinor: Minor
  /** renegotiation: share of each future occurrence of the linked recurring cost that is saved */
  reductionPct?: number
  disruption?: number
}

export interface Policy {
  version: string
  validFrom: ISODate
  reserveMinor: Minor
  reserveSource: 'confirmed' | 'default'
  maxSupplierDeferralDays: number
  protectCriticalSuppliers: boolean
  debtLimitMinor: Minor
  allowFinancing: boolean
  maxActionsPerPlan: number | null
  effortCapacityHours: number | null
  approvers: string[]
  riskTolerance: 'low' | 'medium' | 'high'
  strategicGoals: string[]
  growthIntent: boolean
  robustScenarios: string[]
  materialityMinor: Minor
  objectiveOrder: string[]
  savingsTargetMinor?: Minor
  recoveryTargetMinor?: Minor
}

export interface CashAccount {
  id: string
  name: string
  bank: string
  balanceMinor: Minor
  evidenceId: string
}

export interface Business {
  id: string
  name: string
  code: string
  sector: string
  currency: string
  timezone: string
  fiscalYearStartMonth: number
  /** End-of-day date of the last known actual balance. Day 1 = asOf + 1. */
  asOf: ISODate
  horizonDays: number
  openingMinor: Minor
  accounts: CashAccount[]
  synthetic: boolean
  fixtureId?: string
  note: string
  mission: MissionId
}

export interface HistoryDay {
  date: ISODate
  inflowMinor: Minor
  outflowMinor: Minor
  closingMinor: Minor
  lines: { label: string; amountMinor: Minor; category: Category; counterpartyId: string }[]
}

export interface PlanningAssumptions {
  label: string
  revenueGrowthPctYear: number
  costInflationPctYear: number
  note: string
}

export interface BusinessState {
  business: Business
  policy: Policy
  counterparties: Counterparty[]
  events: CashEvent[]
  settlements: Settlement[]
  recurring: RecurringRule[]
  facilities: Facility[]
  staffing: StaffingPlan[]
  investments: Investment[]
  leakage: LeakageItem[]
  evidence: Evidence[]
  sources: SourceRecord[]
  history: HistoryDay[]
  planning: PlanningAssumptions
}

export type ChangeKind = 'baseline' | 'import' | 'edit' | 'settlement' | 'policy' | 'evidence' | 'eligibility' | 'restore' | 'review'

/** One immutable, hashed version of the business state. */
export interface Snapshot {
  version: number
  hash: string
  parentHash: string | null
  createdAt: string
  actor: string
  reason: string
  changeKind: ChangeKind
  state: BusinessState
}

export type MissionId = 'protect_cash' | 'recover_revenue' | 'optimize_expenses' | 'afford_hire' | 'prepare_expansion' | 'survive_decline'

/** One signed dated cash movement on a path. One stable id per visual packet. */
export interface CashLine {
  id: string
  eventId: string | null
  date: ISODate
  day: number
  amountMinor: Minor
  state: CashState
  origin: 'base' | 'settlement' | 'reversal' | 'reinsert' | 'fee' | 'draw' | 'repayment' | 'recovery' | 'reduction' | 'scenario' | 'rule' | 'hire' | 'capex' | 'return' | 'overdue'
  label: string
  category: Category
  counterpartyId: string
  interventionId?: string
  district: DistrictId
}

export interface DayRow {
  day: number
  date: ISODate
  week: number
  opening: Minor
  inflow: Minor
  outflow: Minor
  closing: Minor
  lineIds: string[]
}

export interface WeekRow {
  week: number
  startDay: number
  endDay: number
  opening: Minor
  inflow: Minor
  outflow: Minor
  closing: Minor
  minClosing: Minor
  phase: 'operational' | 'early_warning' | 'preparation'
}

export interface CashPath {
  mode: PathMode
  opening: Minor
  reserve: Minor
  horizon: number
  days: DayRow[]
  weeks: WeekRow[]
  low: Minor
  lowDay: number
  firstBreachDay: number | null
  firstNegativeDay: number | null
  negativeShortfall: Minor
  reserveGap: Minor
  ending: Minor
  lines: CashLine[]
}
