// Six data-driven missions. Applicability, objective and completion are evaluated from the canonical model,
// the CORE run and verified outcomes — never from a scripted story.
import { cashNow } from './cash.ts'
import type { Workspace } from './governance.ts'
import { current } from './governance.ts'
import type { CoreRun } from './runner.ts'
import type { BusinessState, MissionId, Minor } from './types.ts'
import { fmtMoney } from './util.ts'

export interface MissionDef {
  id: MissionId
  title: string
  question: string
  icon: string
}

export const MISSIONS: MissionDef[] = [
  { id: 'protect_cash', title: 'Protect Your Cash', question: 'Will cash stay above my reserve for the next 13 weeks?', icon: 'shield' },
  { id: 'recover_revenue', title: 'Recover Lost Revenue', question: 'What money am I owed or failing to bill?', icon: 'coins' },
  { id: 'optimize_expenses', title: 'Optimize Business Expenses', question: 'Where can I save without hurting operations?', icon: 'scissors' },
  { id: 'afford_hire', title: 'Can We Afford to Hire?', question: 'When can we add people without breaking the reserve?', icon: 'user-plus' },
  { id: 'prepare_expansion', title: 'Prepare for Expansion', question: 'Can we fund a new branch, when, and how?', icon: 'building' },
  { id: 'survive_decline', title: 'Survive a Revenue Decline', question: 'How do we stay solvent if sales keep falling?', icon: 'trending-down' },
]

export type MissionStatus = 'not_applicable' | 'available' | 'detected' | 'planned' | 'in_progress' | 'target_unmet' | 'achieved'

export interface MissionEval {
  id: MissionId
  title: string
  applicable: boolean
  detected: boolean
  reason: string
  status: MissionStatus
  successCondition: string
  progress: { label: string; value: Minor | null; target: Minor | null }[]
  milestones: { label: string; done: boolean; evidence: string }[]
}

export function missionApplicability(id: MissionId, s: BusinessState): { applicable: boolean; reason: string } {
  const p = cashNow(s, 'safety')
  switch (id) {
    case 'protect_cash':
    case 'survive_decline':
      return p.low < s.policy.reserveMinor ? { applicable: true, reason: `Safety Path low ${fmtMoney(p.low)} on D${p.lowDay} is below the ${fmtMoney(s.policy.reserveMinor)} reserve.` } : { applicable: true, reason: 'Always available as a check; no breach detected in 13 weeks.' }
    case 'recover_revenue':
      return s.leakage.length || s.events.some((e) => e.direction === 'in' && e.dueDate <= s.business.asOf) ? { applicable: true, reason: `${s.leakage.length} leakage finding(s) and overdue receivables in the data.` } : { applicable: false, reason: 'No leakage findings or overdue receivables in this workspace.' }
    case 'optimize_expenses':
      return s.leakage.some((l) => l.kind === 'unused_subscription' || l.kind === 'renegotiation') || s.events.some((e) => e.discretionary) ? { applicable: true, reason: 'Recurring or discretionary costs with legitimate reduction paths exist.' } : { applicable: false, reason: 'No reducible costs modeled.' }
    case 'afford_hire':
      return s.staffing.some((x) => x.status === 'proposed') ? { applicable: true, reason: `${s.staffing.filter((x) => x.status === 'proposed').length} proposed hire(s) in the staffing plan.` } : { applicable: false, reason: 'No staffing plan in this workspace — add a proposed hire.' }
    case 'prepare_expansion':
      return s.investments.some((x) => x.status === 'proposed') ? { applicable: true, reason: 'A proposed investment exists.' } : { applicable: false, reason: 'No investment opportunity modeled.' }
  }
}

export function evaluateMission(id: MissionId, ws: Workspace, run: CoreRun | null): MissionEval {
  const def = MISSIONS.find((m) => m.id === id)!
  const s = current(ws).state
  const ap = missionApplicability(id, s)
  const detected = run?.objective.mission === id
  const plan = ws.plans.filter((p) => p.status === 'selected' || p.status === 'needs_refresh').pop()
  const executed = ws.actions.filter((a) => a.status === 'executed' && a.planId === plan?.id)
  const verified = ws.outcomes.reduce((a, o) => a + o.actualMinor, 0)
  const safety = cashNow(s, 'safety')
  const R = s.policy.reserveMinor
  const progress: MissionEval['progress'] = []
  let success = run?.objective.successCondition ?? ''
  let achieved = false
  if (id === 'protect_cash' || id === 'survive_decline') {
    success = `Verified Safety Path ≥ ${fmtMoney(R)} on every day of the 13 weeks`
    progress.push({ label: 'Safety Path low (canonical, verified data only)', value: safety.low, target: R })
    progress.push({ label: 'Verified receipts from actions', value: verified, target: null })
    achieved = safety.low >= R && ws.outcomes.length > 0
  } else if (id === 'recover_revenue') {
    const target = s.policy.recoveryTargetMinor ?? s.leakage.filter((l) => l.status === 'qualified').reduce((a, l) => a + l.amountMinor, 0)
    success = `Verified recovered cash ≥ ${fmtMoney(target)}`
    progress.push({ label: 'Verified recovered cash', value: verified, target })
    achieved = verified >= target && target > 0
  } else if (id === 'optimize_expenses') {
    const target = s.policy.savingsTargetMinor ?? null
    success = `Savings ≥ ${fmtMoney(target)} verified against lower reconciled bills`
    progress.push({ label: 'Planned savings (conditional)', value: plan?.metrics.valueMinor ?? null, target })
    progress.push({ label: 'Verified savings', value: null, target })
  } else {
    success = 'Growth commitment approved only where the 12–24 month Safety Path holds the reserve'
    progress.push({ label: 'Plan low over growth horizon', value: plan?.metrics.low ?? null, target: R })
  }
  const milestones = [
    { label: 'Objective detected from data', done: detected, evidence: run ? run.objective.rationale[0] ?? '' : 'No CORE run yet' },
    { label: 'Formal solve completed and independently verified', done: !!run?.verification?.pass, evidence: run ? `${run.primary.label} · ${run.engine.name}` : '' },
    { label: 'Plan selected', done: !!plan, evidence: plan ? `${plan.id} on v${plan.snapshotVersion}` : '' },
    { label: 'Actions approved and executed (simulated)', done: executed.length > 0, evidence: `${executed.length} executed` },
    { label: 'Outcome verified by independent evidence', done: ws.outcomes.length > 0, evidence: ws.outcomes.map((o) => `${o.id} ${o.status}`).join(', ') },
  ]
  let status: MissionStatus = !ap.applicable ? 'not_applicable' : detected ? 'detected' : 'available'
  if (ap.applicable && plan) status = plan.targetMet === false ? 'target_unmet' : executed.length ? 'in_progress' : 'planned'
  if (achieved) status = 'achieved'
  return { id, title: def.title, applicable: ap.applicable, detected, reason: ap.reason, status, successCondition: success, progress, milestones }
}
