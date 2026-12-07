// Governance & Decision Operations: versioned immutable snapshots, private scenarios, plans, exact action
// payloads with SHA-256 hashes, approvals bound to payload + snapshot, revalidated simulated execution,
// independent settlement reconciliation (idempotent, partial-aware), hash-chained audit, decision register,
// N09 stale-plan invalidation and N10 verified decision memory. Pure functions: Workspace in → Workspace out.
import { remainingOf } from './cash.ts'
import type { Candidate } from './discovery.ts'
import { changeIntel, type ChangeReport } from './intel.ts'
import type { Metrics } from './runner.ts'
import type { Selection } from './solver/verify.ts'
import type { BusinessState, CashEvent, ChangeKind, ISODate, Minor, Settlement, Snapshot } from './types.ts'
import { addDays, deepClone, diffDays, fmtMoney, hashOf, sha256, stableStringify } from './util.ts'

export type Role = 'owner' | 'finance' | 'accountant' | 'operations' | 'advisor'
export interface Member {
  id: string
  name: string
  role: Role
  scopes: string[]
}

export interface ScenarioAssumptions {
  inflowPct?: number
  costPct?: number
  delayInflowDays?: number
  shifts?: Record<string, number>
  addLines?: { id: string; label: string; amountMinor: Minor; date: ISODate; direction: 'in' | 'out' }[]
  enableFacilities?: string[]
  hire?: { monthlyMinor: Minor; start: ISODate }
}

export interface Scenario {
  id: string
  name: string
  baseVersion: number
  baseHash: string
  assumptions: ScenarioAssumptions
  createdBy: string
  shared: boolean
  createdAt: string
}

export type PlanStatus = 'selected' | 'needs_refresh' | 'superseded' | 'completed'
export interface Plan {
  id: string
  runId: string
  snapshotVersion: number
  snapshotHash: string
  kind: 'strict' | 'diagnostic'
  label: string
  codes: string[]
  selection: Selection[]
  metrics: Metrics
  targetMet: boolean | null
  createdAt: string
  createdBy: string
  status: PlanStatus
  staleReason?: string
  rationale: string
}

export type ActionStatus = 'draft' | 'ready' | 'approved' | 'executing' | 'executed' | 'failed' | 'unknown' | 'invalidated'
export interface ActionPayload {
  type: 'acceleration_request' | 'supplier_deferral_request' | 'internal_task' | 'invoice' | 'deposit_request' | 'facility_draw_request' | 'cancellation' | 'headcount_approval' | 'capex_approval'
  recipient: { name: string; contact: string }
  channel: 'email' | 'portal' | 'internal' | 'bank'
  subject: string
  body: string
  amountMinor: Minor
  currency: string
  references: string[]
  effectiveDate: ISODate
  disclosure: string[]
  reason: string
  impact: string
  prerequisites: string[]
  planId: string
  snapshotHash: string
}
export interface Action {
  id: string
  planId: string
  candidateId: string
  code: string
  eventId?: string
  payload: ActionPayload
  payloadHash: string
  status: ActionStatus
  history: { at: string; from: ActionStatus | null; to: ActionStatus; by: string; note: string }[]
  executedAt?: string
}
export interface Approval {
  id: string
  actionId: string
  approver: string
  role: Role
  payloadHash: string
  snapshotHash: string
  at: string
  valid: boolean
  invalidatedReason?: string
}
export interface BankReceipt {
  bankTxnId: string
  date: ISODate
  amountMinor: Minor
  counterpartyName: string
  reference: string
  direction: 'in' | 'out'
}
export interface Outcome {
  id: string
  actionId?: string
  eventId: string
  plannedMinor: Minor
  actualMinor: Minor
  remainingMinor: Minor
  status: 'pending' | 'verified' | 'partial' | 'failed'
  attribution: string
  settlementId: string
  at: string
}
export interface AuditEntry {
  seq: number
  at: string
  actor: string
  type: string
  detail: string
  refs: string[]
  prevHash: string
  hash: string
}
export interface DecisionRecord {
  id: string
  planId: string
  owner: string
  at: string
  snapshotVersion: number
  snapshotHash: string
  rationale: string
  expected: Metrics
  actual?: { verifiedMinor: Minor; remainingMinor: Minor; note: string }
  status: 'proposed' | 'approved' | 'executing' | 'verified' | 'partial' | 'refreshed'
}
export interface MemoryItem {
  id: string
  decisionId: string | null
  code: string
  counterpartyId: string
  plannedMinor: Minor
  verifiedMinor: Minor
  realization: number
  daysEarly: number
  at: string
}
export interface CommentItem {
  id: string
  scenarioId: string
  author: string
  text: string
  at: string
}
export interface Vote {
  scenarioId: string
  memberId: string
  choice: 'support' | 'concern'
  at: string
}
export interface ReoptEvent {
  at: string
  fromVersion: number
  toVersion: number
  material: boolean
  reasons: string[]
  invalidatedPlans: string[]
  invalidatedApprovals: string[]
  rejectedRuns: string[]
}

export interface Workspace {
  id: string
  name: string
  snapshots: Snapshot[]
  scenarios: Scenario[]
  plans: Plan[]
  actions: Action[]
  approvals: Approval[]
  outcomes: Outcome[]
  register: DecisionRecord[]
  audit: AuditEntry[]
  members: Member[]
  comments: CommentItem[]
  votes: Vote[]
  memory: MemoryItem[]
  reopt: ReoptEvent[]
  outbox: { actionId: string; at: string; channel: string; note: string }[]
  milestones: { id: string; label: string; at: string; evidence: string }[]
}

let clock = 0
/** Timestamp source; tests may pin it. */
export const stamp = (): string => (clockOverride ? new Date(Date.UTC(2027, 0, 3, 9) + ++clock * 60000).toISOString() : new Date().toISOString())
let clockOverride = false
export function useLogicalClock(on = true) {
  clockOverride = on
  clock = 0
}

export const current = (ws: Workspace): Snapshot => ws.snapshots[ws.snapshots.length - 1]
export const snapshotHash = (state: BusinessState): string => hashOf(state)

export function appendAudit(ws: Workspace, actor: string, type: string, detail: string, refs: string[] = []): Workspace {
  const prev = ws.audit[ws.audit.length - 1]
  const seq = (prev?.seq ?? 0) + 1
  const at = stamp()
  const prevHash = prev?.hash ?? '0'.repeat(64)
  const hash = sha256(prevHash + stableStringify({ seq, at, actor, type, detail, refs }))
  return { ...ws, audit: [...ws.audit, { seq, at, actor, type, detail, refs, prevHash, hash }] }
}

export function verifyAuditChain(audit: AuditEntry[]): { ok: boolean; brokenAt: number | null } {
  let prev = '0'.repeat(64)
  for (const a of audit) {
    const h = sha256(prev + stableStringify({ seq: a.seq, at: a.at, actor: a.actor, type: a.type, detail: a.detail, refs: a.refs }))
    if (a.prevHash !== prev || a.hash !== h) return { ok: false, brokenAt: a.seq }
    prev = a.hash
  }
  return { ok: true, brokenAt: null }
}

export function createWorkspace(state: BusinessState, members: Member[] = [{ id: 'owner', name: 'Business owner', role: 'owner', scopes: ['all'] }]): Workspace {
  const s: Snapshot = { version: 1, hash: snapshotHash(state), parentHash: null, createdAt: stamp(), actor: 'system', reason: state.business.fixtureId ? `Imported fixture ${state.business.fixtureId}` : 'Baseline synthetic dataset', changeKind: 'baseline', state }
  const ws: Workspace = { id: state.business.id, name: state.business.name, snapshots: [s], scenarios: [], plans: [], actions: [], approvals: [], outcomes: [], register: [], audit: [], members, comments: [], votes: [], memory: [], reopt: [], outbox: [], milestones: [] }
  return appendAudit(ws, 'system', 'snapshot', `v1 ${s.reason}`, [s.hash])
}

/**
 * Append a new immutable snapshot. Material changes (N09) mark selected plans Needs Refresh, invalidate their
 * approvals and return the change report so callers can trigger re-optimization.
 */
export function commitSnapshot(ws: Workspace, next: BusinessState, meta: { actor: string; reason: string; kind: ChangeKind }): { ws: Workspace; change: ChangeReport } {
  const cur = current(ws)
  const change = changeIntel(cur.state, next)
  const s: Snapshot = { version: cur.version + 1, hash: snapshotHash(next), parentHash: cur.hash, createdAt: stamp(), actor: meta.actor, reason: meta.reason, changeKind: meta.kind, state: next }
  let out: Workspace = { ...ws, snapshots: [...ws.snapshots, s] }
  out = appendAudit(out, meta.actor, 'snapshot', `v${s.version} ${meta.reason}`, [s.hash, cur.hash])
  const invalidatedPlans: string[] = []
  const invalidatedApprovals: string[] = []
  if (change.material) {
    const why = `Snapshot v${s.version}: ${change.reasons.join('; ')}`
    out = {
      ...out,
      plans: out.plans.map((p) => (p.status === 'selected' && p.snapshotHash !== s.hash ? (invalidatedPlans.push(p.id), { ...p, status: 'needs_refresh' as PlanStatus, staleReason: why }) : p)),
    }
    const staleActions = new Set(out.actions.filter((a) => invalidatedPlans.includes(a.planId) && !['executed', 'failed', 'unknown'].includes(a.status)).map((a) => a.id))
    out = {
      ...out,
      approvals: out.approvals.map((a) => (a.valid && staleActions.has(a.actionId) ? (invalidatedApprovals.push(a.id), { ...a, valid: false, invalidatedReason: why }) : a)),
      actions: out.actions.map((a) => (staleActions.has(a.id) ? { ...a, status: 'invalidated' as ActionStatus, history: [...a.history, { at: stamp(), from: a.status, to: 'invalidated' as ActionStatus, by: 'system', note: why }] } : a)),
    }
    if (invalidatedPlans.length) out = appendAudit(out, 'system', 'invalidate', `${invalidatedPlans.length} plan(s), ${invalidatedApprovals.length} approval(s) invalidated — ${why}`, invalidatedPlans)
  }
  out = { ...out, reopt: [...out.reopt, { at: stamp(), fromVersion: cur.version, toVersion: s.version, material: change.material, reasons: change.reasons, invalidatedPlans, invalidatedApprovals, rejectedRuns: [] }] }
  return { ws: out, change }
}

// ---------------------------------------------------------------- scenarios (private, never mutate actual)

export function scenarioState(state: BusinessState, a: ScenarioAssumptions): BusinessState {
  const s = deepClone(state)
  for (const e of s.events) {
    if (a.shifts?.[e.id]) e.dueDate = addDays(e.dueDate, a.shifts[e.id])
    if (e.direction === 'in' && a.delayInflowDays) e.dueDate = addDays(e.dueDate, a.delayInflowDays)
    if (e.direction === 'in' && a.inflowPct !== undefined) e.amountMinor = Math.round(e.amountMinor * (1 + a.inflowPct / 100))
    if (e.direction === 'out' && a.costPct !== undefined && !e.mandatory) e.amountMinor = Math.round(e.amountMinor * (1 + a.costPct / 100))
    if (e.direction === 'out' && a.costPct !== undefined && e.mandatory) e.amountMinor = Math.round(e.amountMinor * (1 + a.costPct / 100))
  }
  for (const r of s.recurring) {
    if (r.direction === 'in' && a.inflowPct !== undefined) r.amountMinor = Math.round(r.amountMinor * (1 + a.inflowPct / 100))
    if (r.direction === 'out' && a.costPct !== undefined) r.amountMinor = Math.round(r.amountMinor * (1 + a.costPct / 100))
  }
  for (const l of a.addLines ?? []) s.events.push({ id: `SCN-${l.id}`, category: l.direction === 'in' ? 'receipt' : 'operating', direction: l.direction, counterpartyId: 'scenario', label: `Scenario · ${l.label}`, amountMinor: l.amountMinor, currency: s.business.currency, dueDate: l.date, certainty: 'committed', mandatory: false, evidenceIds: [], sourceIds: [], changePaths: [], synthetic: true })
  for (const f of s.facilities) if (a.enableFacilities?.includes(f.id)) f.enabled = true
  if (a.hire) s.staffing.push({ id: 'SCN-HIRE', role: 'Scenario hire', monthlyCostMinor: a.hire.monthlyMinor, oneOffCostMinor: 0, startOptions: [a.hire.start], status: 'approved', evidenceIds: [] })
  return s
}

export function addScenario(ws: Workspace, name: string, assumptions: ScenarioAssumptions, by: string, shared = false): Workspace {
  const cur = current(ws)
  const sc: Scenario = { id: `SCN-${ws.scenarios.length + 1}`, name, baseVersion: cur.version, baseHash: cur.hash, assumptions, createdBy: by, shared, createdAt: stamp() }
  return appendAudit({ ...ws, scenarios: [...ws.scenarios, sc] }, by, 'scenario', `Created private scenario "${name}" on v${cur.version} (actual records unchanged)`, [sc.id])
}

// ---------------------------------------------------------------- plans and actions

export function selectPlan(ws: Workspace, p: Omit<Plan, 'id' | 'createdAt' | 'status'>): { ws: Workspace; plan: Plan } {
  const plan: Plan = { ...p, id: `PLAN-${ws.plans.length + 1}`, createdAt: stamp(), status: 'selected' }
  const plans = ws.plans.map((x) => (x.status === 'selected' || x.status === 'needs_refresh' ? { ...x, status: 'superseded' as PlanStatus } : x))
  let out: Workspace = { ...ws, plans: [...plans, plan] }
  out = { ...out, register: [...out.register, { id: `DEC-${out.register.length + 1}`, planId: plan.id, owner: p.createdBy, at: plan.createdAt, snapshotVersion: p.snapshotVersion, snapshotHash: p.snapshotHash, rationale: p.rationale, expected: p.metrics, status: 'proposed' }] }
  return { ws: appendAudit(out, p.createdBy, 'plan', `Selected ${plan.id}: ${p.codes.join('+') || 'no action'} (${p.label}) on v${p.snapshotVersion}`, [plan.id, p.runId, p.snapshotHash]), plan }
}

function payloadFor(state: BusinessState, c: Candidate, s: Selection, plan: Plan): { payload: ActionPayload; eventId?: string } {
  const opt = c.options.find((o) => o.key === s.optionKey)!
  const cp = state.counterparties.find((x) => x.id === c.counterpartyId)
  const recipient = { name: cp?.name ?? c.counterpartyId, contact: cp?.contact ?? (cp?.kind === 'internal' || cp?.kind === 'employee' ? 'internal task' : 'contact on file') }
  const e: CashEvent | undefined = c.targetEventId ? state.events.find((x) => x.id === c.targetEventId) : undefined
  const rem = e ? remainingOf(state, e) : (opt.valueMinor || (s.amountMinor ?? 0))
  const cur = state.business.currency
  const base = { recipient, currency: cur, planId: plan.id, snapshotHash: plan.snapshotHash, prerequisites: c.prerequisites, effectiveDate: opt.date, references: [c.code, ...(e ? [e.id, e.reference ?? ''] : [])].filter(Boolean) }
  const f = (m: Minor) => fmtMoney(m)
  const impact = `Plan projected low ${f(plan.metrics.low)} (conditional on execution and counterparty agreement).`
  if (c.kind === 'recover' && e)
    return { eventId: e.id, payload: { ...base, type: 'acceleration_request', channel: 'email', subject: `Payment of ${e.reference ?? e.id} by ${opt.date}`, body: `Dear ${recipient.name},\n\nAs agreed, please settle the outstanding ${f(rem)} for ${e.reference ?? e.id} on ${opt.date} instead of ${e.dueDate}.${opt.costMinor ? ` The agreed early-settlement cost of ${f(opt.costMinor)} applies.` : ''}\n\nThank you.`, amountMinor: rem, disclosure: ['Invoice reference', 'Outstanding amount', 'Requested date'], reason: c.reasons.join(' '), impact } }
  if (c.kind === 'recover')
    return { payload: { ...base, type: c.source.type === 'leakage' && /deposit/i.test(c.title) ? 'deposit_request' : 'invoice', channel: 'email', subject: c.title, body: `Dear ${recipient.name},\n\nPlease find our invoice / request for ${f(rem)} (${c.title}) due ${opt.date}.\n\nThank you.`, amountMinor: rem, disclosure: ['Service description', 'Amount', 'Due date'], reason: c.reasons.join(' '), impact } }
  if (c.kind === 'protect' && e)
    return { eventId: e.id, payload: { ...base, type: 'supplier_deferral_request', channel: 'email', subject: `Payment schedule for ${e.reference ?? e.id}`, body: `Dear ${recipient.name},\n\nUnder our agreement we will pay ${f(rem)} for ${e.reference ?? e.id} on ${opt.date} (originally ${e.dueDate})${opt.costMinor ? `, including the agreed fee of ${f(opt.costMinor)}` : ''}.\n\nKind regards.`, amountMinor: rem, disclosure: ['Bill reference', 'Amount', 'New payment date'], reason: c.reasons.join(' '), impact } }
  if (c.kind === 'fund')
    return { payload: { ...base, type: 'facility_draw_request', channel: 'bank', subject: `Draw request · ${c.title}`, body: `Request to draw ${f(s.amountMinor ?? opt.lines.find((l) => l.origin === 'draw')?.amountMinor ?? 0)} on ${opt.date}. Repayment schedule per facility terms.`, amountMinor: s.amountMinor ?? opt.lines.find((l) => l.origin === 'draw')?.amountMinor ?? 0, disclosure: ['Draw amount', 'Draw date'], reason: c.reasons.join(' '), impact } }
  if (c.kind === 'hire') return { payload: { ...base, type: 'headcount_approval', channel: 'internal', subject: c.title, body: `Approve ${c.title} starting ${opt.date}.`, amountMinor: 0, disclosure: [], reason: c.reasons.join(' '), impact } }
  if (c.kind === 'invest') return { payload: { ...base, type: 'capex_approval', channel: 'internal', subject: c.title, body: `Approve ${c.title} on ${opt.date}.`, amountMinor: 0, disclosure: [], reason: c.reasons.join(' '), impact } }
  return { eventId: e?.id, payload: { ...base, type: c.kind === 'reduce' ? 'cancellation' : 'internal_task', channel: 'internal', subject: c.title, body: `${c.title}${e ? ` — ${e.label} ${f(rem)} moves to ${opt.date}` : ''}.`, amountMinor: rem, disclosure: [], reason: c.reasons.join(' '), impact } }
}

export function draftActions(ws: Workspace, plan: Plan, candidates: Candidate[], actor: string): Workspace {
  const state = current(ws).state
  const actions: Action[] = plan.selection.map((s, i) => {
    const c = candidates.find((x) => x.id === s.candidateId)!
    const { payload, eventId } = payloadFor(state, c, s, plan)
    return { id: `ACT-${ws.actions.length + i + 1}`, planId: plan.id, candidateId: c.id, code: c.code, eventId, payload, payloadHash: hashOf(payload), status: 'draft', history: [{ at: stamp(), from: null, to: 'draft', by: actor, note: 'Drafted from selected plan' }] }
  })
  return appendAudit({ ...ws, actions: [...ws.actions, ...actions] }, actor, 'actions', `Drafted ${actions.length} action(s) for ${plan.id}`, actions.map((a) => a.id))
}

export class GovernanceError extends Error {}

const roleOf = (ws: Workspace, actor: string): Role | null => ws.members.find((m) => m.id === actor)?.role ?? null

export function transition(ws: Workspace, actionId: string, to: ActionStatus, actor: string, note = ''): Workspace {
  const a = ws.actions.find((x) => x.id === actionId)
  if (!a) throw new GovernanceError(`Unknown action ${actionId}`)
  const plan = ws.plans.find((p) => p.id === a.planId)
  const allowed: Record<ActionStatus, ActionStatus[]> = { draft: ['ready'], ready: ['approved', 'draft'], approved: ['executing'], executing: ['executed', 'failed', 'unknown'], executed: [], failed: [], unknown: [], invalidated: [] }
  if (!allowed[a.status].includes(to)) throw new GovernanceError(`Transition ${a.status} → ${to} not allowed`)
  let out = ws
  if (to === 'approved') {
    const role = roleOf(ws, actor)
    const policyApprovers = current(ws).state.policy.approvers
    if (!role || !(policyApprovers.includes(role) || policyApprovers.includes(actor))) throw new GovernanceError(`${actor} (${role ?? 'unknown role'}) is not an authorized approver`)
    if (!plan || plan.status !== 'selected') throw new GovernanceError('Plan is not current (Needs Refresh or superseded) — approval refused')
    const ap: Approval = { id: `APR-${ws.approvals.length + 1}`, actionId, approver: actor, role, payloadHash: a.payloadHash, snapshotHash: current(ws).hash, at: stamp(), valid: true }
    out = appendAudit({ ...out, approvals: [...out.approvals, ap] }, actor, 'approve', `${ap.id} approves ${actionId} payload ${a.payloadHash.slice(0, 12)}`, [ap.id, a.payloadHash])
  }
  if (to === 'executing') {
    const ap = ws.approvals.filter((x) => x.actionId === actionId).pop()
    if (!ap || !ap.valid) throw new GovernanceError('No valid approval — execution blocked')
    if (ap.payloadHash !== a.payloadHash) throw new GovernanceError('Approved payload hash differs from current payload — execution blocked')
    if (!plan || plan.status !== 'selected') throw new GovernanceError('Plan is stale (Needs Refresh) — execution blocked')
    if (roleOf(ws, actor) === null) throw new GovernanceError('Unknown actor — permission revalidation failed')
  }
  const next: Action = { ...a, status: to, history: [...a.history, { at: stamp(), from: a.status, to, by: actor, note }], executedAt: to === 'executed' ? stamp() : a.executedAt }
  out = { ...out, actions: out.actions.map((x) => (x.id === actionId ? next : x)) }
  if (to === 'executed') out = { ...out, outbox: [...out.outbox, { actionId, at: stamp(), channel: a.payload.channel, note: 'Prototype channel: recorded in local outbox. No external message, payment or bank instruction left THIRVIVE.' }] }
  return appendAudit(out, actor, 'action', `${actionId}: ${a.status} → ${to}${note ? ` (${note})` : ''}`, [actionId])
}

/** Simulated execution through the prototype channel. Executed ≠ achieved: no cash changes here. */
export function executeAction(ws: Workspace, actionId: string, actor: string): Workspace {
  const w1 = transition(ws, actionId, 'executing', actor, 'Revalidated approval, payload hash, plan freshness and permission')
  return transition(w1, actionId, 'executed', actor, 'Prototype channel (simulated send)')
}

/** Editing a payload after approval changes its hash and invalidates the old approval. */
export function editPayload(ws: Workspace, actionId: string, patch: Partial<ActionPayload>, actor: string): Workspace {
  const a = ws.actions.find((x) => x.id === actionId)
  if (!a) throw new GovernanceError(`Unknown action ${actionId}`)
  if (['executed', 'executing'].includes(a.status)) throw new GovernanceError('Cannot edit an executed action')
  const payload = { ...a.payload, ...patch }
  const payloadHash = hashOf(payload)
  if (payloadHash === a.payloadHash) return ws
  const reason = `Payload revised by ${actor} (${Object.keys(patch).join(', ')}) — old approval no longer matches`
  const approvals = ws.approvals.map((x) => (x.actionId === actionId && x.valid ? { ...x, valid: false, invalidatedReason: reason } : x))
  const actions = ws.actions.map((x) => (x.id === actionId ? { ...x, payload, payloadHash, status: 'draft' as ActionStatus, history: [...x.history, { at: stamp(), from: x.status, to: 'draft' as ActionStatus, by: actor, note: reason }] } : x))
  return appendAudit({ ...ws, approvals, actions }, actor, 'edit', `${actionId} payload ${a.payloadHash.slice(0, 10)} → ${payloadHash.slice(0, 10)}; approvals invalidated`, [actionId])
}

// ---------------------------------------------------------------- outcome reconciliation (independent evidence)

export interface ReconcileResult {
  ws: Workspace
  status: 'matched' | 'duplicate' | 'review'
  outcome?: Outcome
  change?: ChangeReport
  message: string
}

export function reconcileReceipt(ws: Workspace, r: BankReceipt, actor = 'bank_feed'): ReconcileResult {
  const state = current(ws).state
  if (state.settlements.some((s) => s.bankTxnId === r.bankTxnId)) return { ws: appendAudit(ws, actor, 'reconcile', `Duplicate callback ${r.bankTxnId} ignored (idempotent)`, [r.bankTxnId]), status: 'duplicate', message: `Bank transaction ${r.bankTxnId} was already reconciled — ignored.` }
  const open = state.events.filter((e) => !e.cancelled && e.direction === r.direction && remainingOf(state, e) > 0)
  const byRef = open.filter((e) => r.reference && (e.reference === r.reference || e.id === r.reference))
  let target: CashEvent | undefined = byRef.length === 1 ? byRef[0] : undefined
  let rule = 'reference'
  if (!target) {
    const cand = open.filter((e) => {
      const cp = state.counterparties.find((c) => c.id === e.counterpartyId)
      return cp && cp.name.toLowerCase().includes(r.counterpartyName.toLowerCase()) && r.amountMinor <= remainingOf(state, e)
    })
    if (cand.length === 1) {
      target = cand[0]
      rule = 'counterparty + amount ≤ remaining'
    }
  }
  if (!target) return { ws: appendAudit(ws, actor, 'reconcile', `Receipt ${r.bankTxnId} ${fmtMoney(r.amountMinor)} ambiguous → review queue (not counted)`, [r.bankTxnId]), status: 'review', message: 'No unique match — held for review, never counted twice.' }
  const rem = remainingOf(state, target)
  const applied = Math.min(rem, r.amountMinor)
  const st: Settlement = { id: `SET-${state.settlements.length + 1}`, eventId: target.id, date: r.date, amountMinor: applied, bankTxnId: r.bankTxnId, evidenceId: `EV-BANK-${r.bankTxnId}`, recordedAt: stamp(), method: 'synthetic', note: `Matched by ${rule}` }
  const next: BusinessState = {
    ...state,
    settlements: [...state.settlements, st],
    evidence: [...state.evidence, { id: st.evidenceId, type: 'bank', title: `Synthetic bank receipt ${r.bankTxnId}`, provenance: 'Synthetic bank feed (prototype)', receivedAt: r.date, freshness: 'current', confidence: 'strong', rawHash: hashOf(r), scope: 'finance' }],
  }
  const committed = commitSnapshot(ws, next, { actor, reason: `Verified receipt ${r.bankTxnId} ${fmtMoney(applied)} → ${target.id}`, kind: 'settlement' })
  let out = committed.ws
  const action = out.actions.filter((a) => a.eventId === target!.id && a.status === 'executed').pop() ?? out.actions.filter((a) => a.eventId === target!.id).pop()
  const remaining = rem - applied
  const daysEarly = diffDays(target.dueDate, r.date)
  const attribution = action && action.status === 'executed' && daysEarly > 0 ? `Qualified: receipt arrived ${daysEarly} day(s) before the original due date after ${action.id} was sent. Acceleration is plausible, not proven.` : action ? 'Not attributable: receipt not earlier than the original schedule, or action not executed.' : 'No related action — natural settlement.'
  const outcome: Outcome = { id: `OUT-${out.outcomes.length + 1}`, actionId: action?.id, eventId: target.id, plannedMinor: action?.payload.amountMinor ?? rem, actualMinor: applied, remainingMinor: remaining, status: remaining === 0 ? 'verified' : 'partial', attribution, settlementId: st.id, at: stamp() }
  out = { ...out, outcomes: [...out.outcomes, outcome] }
  if (action) {
    const plan = out.plans.find((p) => p.id === action.planId)
    out = { ...out, memory: [...out.memory, { id: `MEM-${out.memory.length + 1}`, decisionId: out.register.find((d) => d.planId === plan?.id)?.id ?? null, code: action.code, counterpartyId: target.counterpartyId, plannedMinor: outcome.plannedMinor, verifiedMinor: applied, realization: outcome.plannedMinor ? applied / outcome.plannedMinor : 0, daysEarly, at: stamp() }] }
    out = { ...out, register: out.register.map((d) => (d.planId === action.planId ? { ...d, actual: { verifiedMinor: (d.actual?.verifiedMinor ?? 0) + applied, remainingMinor: remaining, note: attribution }, status: remaining === 0 ? 'verified' : 'partial' } : d)) }
  }
  if (r.amountMinor > applied) out = appendAudit(out, actor, 'reconcile', `Excess ${fmtMoney(r.amountMinor - applied)} on ${r.bankTxnId} held for review`, [r.bankTxnId])
  out = appendAudit(out, actor, 'outcome', `${outcome.id}: ${outcome.status} ${fmtMoney(applied)} of ${fmtMoney(outcome.plannedMinor)}; remaining ${fmtMoney(remaining)}`, [outcome.id, st.id])
  return { ws: out, status: 'matched', outcome, change: committed.change, message: `${fmtMoney(applied)} matched to ${target.id} (${rule}); ${fmtMoney(remaining)} remains outstanding.` }
}

/** Learning loop (N10): realized vs planned for a counterparty from verified history only. */
export function learnedRealization(ws: Workspace, counterpartyId: string): { rate: number; n: number } | null {
  const m = ws.memory.filter((x) => x.counterpartyId === counterpartyId)
  if (!m.length) return null
  return { rate: m.reduce((s, x) => s + x.realization, 0) / m.length, n: m.length }
}

/** Reject solver responses computed on a snapshot that is no longer current. */
export function acceptRun(ws: Workspace, runSnapshotHash: string): boolean {
  return current(ws).hash === runSnapshotHash
}
