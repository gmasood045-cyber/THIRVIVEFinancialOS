// User operations. Every change goes through governance: new immutable snapshot, audit entry, stale-plan
// invalidation and automatic re-optimization. Hypothetical scenarios never touch the canonical state.
import * as G from '../core/governance.ts'
import type { Alternative } from '../core/runner.ts'
import type { BusinessState } from '../core/types.ts'
import { deepClone } from '../core/util.ts'
import { cue } from '../ui/sound.ts'
import { useStore } from './store.ts'

const S = () => useStore.getState()
const ws = () => S().workspaces[S().activeId]
const run = () => S().runs[G.current(ws()).hash] ?? null

function guard<T>(f: () => T): T | null {
  try {
    return f()
  } catch (e) {
    S().toast('err', (e as Error).message)
    cue('warn')
    return null
  }
}

export function selectPlan(alt?: Alternative) {
  const r = run()
  if (!r) return S().toast('warn', 'No current CORE run for this snapshot yet.')
  const cur = G.current(ws())
  if (r.snapshotHash !== cur.hash) return S().toast('err', 'Stale run rejected: the snapshot changed. Re-optimizing.')
  if (r.verification && !r.verification.pass) return S().toast('err', 'Independent verification failed — plan cannot be selected.')
  const a = alt ?? r.alternatives.find((x) => x.id === 'primary')
  if (!a || !a.selection.length) return S().toast('warn', 'This alternative has no actions to plan.')
  if (a.requiresEnabling?.length) return S().toast('warn', `Enable ${a.requiresEnabling.join(', ')} first (Funding Intelligence). Optional financing is never assumed.`)
  S().update((w) => {
    const p = G.selectPlan(w, { runId: r.runId, snapshotVersion: cur.version, snapshotHash: cur.hash, kind: a.status === 'OPTIMAL' && a.targetMet ? 'strict' : 'diagnostic', label: a.id === 'primary' ? r.primary.label : a.label, codes: a.codes, selection: a.selection, metrics: a.metrics, targetMet: a.targetMet, createdBy: S().ui.actor, rationale: r.explanation.join(' ') })
    return G.draftActions(p.ws, p.plan, r.discovery.candidates, S().ui.actor)
  })
  cue('save')
  S().toast(a.targetMet ? 'ok' : 'warn', `Plan ${a.codes.join('+')} selected and ${a.selection.length} action draft(s) created.${a.targetMet ? '' : ' Target remains unmet — this is not a success.'}`)
}

export function commitState(mut: (s: BusinessState) => void, reason: string, kind: Parameters<typeof G.commitSnapshot>[2]['kind']) {
  const next = deepClone(G.current(ws()).state)
  mut(next)
  S().commit(next, { reason, kind })
}

export const toggleFacility = (id: string) =>
  commitState(
    (s) => {
      const f = s.facilities.find((x) => x.id === id)
      if (f) f.enabled = !f.enabled
    },
    `Owner ${G.current(ws()).state.facilities.find((x) => x.id === id)?.enabled ? 'disabled' : 'enabled'} optional facility ${id}`,
    'eligibility',
  )

export const setAvailability = (code: string, available: boolean) =>
  commitState(
    (s) => {
      for (const e of s.events) for (const cp of e.changePaths) if (cp.id === code) cp.available = available
    },
    `Intervention ${code} marked ${available ? 'available' : 'unavailable'}`,
    'eligibility',
  )

export const setRobust = (ids: string[]) =>
  commitState(
    (s) => {
      s.policy.robustScenarios = ids
      s.policy.version = `POL-${Number(s.policy.version.split('-')[1] ?? 1) + 1}`
    },
    `Policy: robust scenarios ${ids.join(', ') || 'none'}`,
    'policy',
  )

export function act(id: string, to: G.ActionStatus) {
  const r = guard(() => G.transition(ws(), id, to, S().ui.actor))
  if (r) {
    S().update(() => r)
    if (to === 'approved') cue('approve')
  }
}
export function execute(id: string) {
  const r = guard(() => G.executeAction(ws(), id, S().ui.actor))
  if (r) {
    S().update(() => r)
    S().toast('info', `${id} executed through the prototype channel. Executed ≠ achieved: cash changes only when independent bank evidence arrives.`)
  }
}
export function editPayload(id: string, patch: Partial<G.ActionPayload>) {
  const r = guard(() => G.editPayload(ws(), id, patch, S().ui.actor))
  if (r) {
    S().update(() => r)
    S().toast('warn', `Payload of ${id} revised — previous approval invalidated.`)
  }
}

export function receive(receipt: G.BankReceipt) {
  const r = G.reconcileReceipt(ws(), receipt)
  S().update(() => r.ws)
  S().toast(r.status === 'matched' ? 'ok' : r.status === 'duplicate' ? 'info' : 'warn', r.message)
  if (r.status === 'matched') cue('verified')
  return r
}

export function addScenario(name: string, a: G.ScenarioAssumptions, shared: boolean) {
  S().update((w) => G.addScenario(w, name, a, S().ui.actor, shared))
  cue('simulate')
}
export function comment(scenarioId: string, text: string) {
  S().update((w) => G.appendAudit({ ...w, comments: [...w.comments, { id: `C-${w.comments.length + 1}`, scenarioId, author: S().ui.actor, text, at: new Date().toISOString() }] }, S().ui.actor, 'comment', `Comment on ${scenarioId}`, [scenarioId]))
}
export function vote(scenarioId: string, choice: 'support' | 'concern') {
  S().update((w) => ({ ...w, votes: [...w.votes.filter((v) => !(v.scenarioId === scenarioId && v.memberId === S().ui.actor)), { scenarioId, memberId: S().ui.actor, choice, at: new Date().toISOString() }] }))
}
