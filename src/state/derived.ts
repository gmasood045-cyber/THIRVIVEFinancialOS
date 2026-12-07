// View models derived from the one canonical snapshot (+ optional selected plan overlay). No second engine.
import { useMemo } from 'react'
import { balanceOn, cashNow, DISTRICT_OF, effectiveDate, remainingOf } from '../core/cash.ts'
import type { Candidate } from '../core/discovery.ts'
import { levelOf, type Level } from '../core/intel.ts'
import type { CoreRun } from '../core/runner.ts'
import type { BusinessState, CashLine, CashPath, DistrictId, Minor } from '../core/types.ts'
import { useRun, useSnapshot, useStore } from './store.ts'

export function planLines(run: CoreRun | null, codes?: string[]): CashLine[] {
  if (!run) return []
  const sel = codes ? run.discovery.candidates.filter((c) => codes.includes(c.code)).map((c) => ({ candidateId: c.id, optionKey: c.options[0].key })) : run.primary.selection
  const out: CashLine[] = []
  for (const s of sel) {
    const c: Candidate | undefined = run.discovery.candidates.find((x) => x.id === s.candidateId)
    const o = c?.options.find((x) => x.key === s.optionKey)
    if (o) out.push(...o.lines)
  }
  return out
}

export function usePaths() {
  const snap = useSnapshot()
  const run = useRun()
  const mode = useStore((s) => s.ui.mode)
  return useMemo(() => {
    const base = cashNow(snap.state, mode)
    const other = cashNow(snap.state, mode === 'safety' ? 'expected' : 'safety')
    const pl = planLines(run)
    const plan = pl.length ? cashNow(snap.state, mode, pl) : null
    return { base, other, plan, state: snap.state, snap, run }
  }, [snap, run, mode])
}

export const LEVEL_COLOR: Record<Level, string> = { healthy: '#35CDA2', watch: '#E8B75A', pressure: '#F08B46', critical: '#EF6969' }

export interface DistrictVM {
  id: DistrictId
  name: string
  nameAr: string
  value: Minor | null
  sign: '+' | '−' | ''
  sub: string
  level: Level
  unknown: boolean
  count: number
  atRisk: number
}

export interface PacketVM {
  line: CashLine
  progress: number
  departed: boolean
  atRisk: boolean
  ghost: boolean
}

const NAMES: Record<DistrictId, [string, string]> = {
  core: ['Cash Core', 'نواة النقد'],
  customers: ['Customers · Receivables', 'العملاء · المستحقات'],
  suppliers: ['Suppliers · Payables', 'الموردون · الدائنون'],
  operations: ['Operations Center', 'مركز العمليات'],
  payroll: ['Payroll & Tax', 'الرواتب والضرائب'],
  funding: ['Funding Center', 'مركز التمويل'],
  recovery: ['Recovery Hub', 'مركز الاسترداد'],
  evidence: ['Evidence Vault', 'خزنة الأدلة'],
  depot: ['Action Depot', 'مستودع الإجراءات'],
  hq: ['AI Headquarters', 'مقر الذكاء الاصطناعي'],
  lab: ['Decision Lab', 'مختبر القرار'],
}
export const districtName = (id: DistrictId, lang: 'en' | 'ar') => NAMES[id][lang === 'ar' ? 1 : 0]

/** Districts, packets and Cash Core values at the selected day — the semantic contract of the 3D world. */
export function worldModel(state: BusinessState, path: CashPath, day: number, run: CoreRun | null, withPlan: boolean, lookahead = 91) {
  const R = state.policy.reserveMinor
  const lines = path.lines.filter((l) => l.day >= 1 && l.day <= path.horizon)
  const windowL = lines.filter((l) => l.day >= day)
  const by = (d: DistrictId) => windowL.filter((l) => l.district === d)
  const lowAfter = (l: CashLine) => balanceOn(path, l.day)
  const lvlFor = (ls: CashLine[]) => {
    const worst = ls.filter((l) => l.amountMinor < 0).reduce((m, l) => Math.min(m, lowAfter(l)), Number.POSITIVE_INFINITY)
    return worst === Number.POSITIVE_INFINITY ? 'healthy' : levelOf(worst, R)
  }
  const sumL = (ls: CashLine[]) => ls.reduce((a, l) => a + l.amountMinor, 0)
  const d = (id: DistrictId, ls: CashLine[], extra: Partial<DistrictVM> = {}): DistrictVM => {
    const v = sumL(ls)
    return { id, name: NAMES[id][0], nameAr: NAMES[id][1], value: ls.length ? Math.abs(v) : state.events.some((e) => DISTRICT_OF[e.category] === id) ? 0 : null, sign: v > 0 ? '+' : v < 0 ? '−' : '', sub: `${ls.length} items · ${ls.filter((l) => l.amountMinor < 0 && lowAfter(l) < R).length} at risk`, level: lvlFor(ls), unknown: !state.events.some((e) => DISTRICT_OF[e.category] === id) && !state.recurring.some((r) => DISTRICT_OF[r.category] === id), count: ls.length, atRisk: ls.filter((l) => l.amountMinor < 0 && lowAfter(l) < R).length, ...extra }
  }
  const cand = run?.discovery.candidates ?? []
  const recov = cand.filter((c) => c.kind === 'recover')
  const recovVal = recov.filter((c) => c.eligibility === 'eligible').reduce((a, c) => a + Math.max(0, ...c.options.map((o) => o.lines.filter((l) => l.amountMinor > 0).reduce((s, l) => s + l.amountMinor, 0) + o.lines.filter((l) => l.origin === 'reversal').reduce((s, l) => s + l.amountMinor, 0))), 0)
  const fac = state.facilities
  const facVal = fac.reduce((a, f) => a + (f.kind === 'fixed' ? f.drawMinor : f.limitMinor), 0)
  const cur = balanceOn(path, day)
  const districts: DistrictVM[] = [
    d('customers', by('customers')),
    d('suppliers', by('suppliers')),
    d('operations', by('operations')),
    d('payroll', by('payroll')),
    { id: 'funding', name: NAMES.funding[0], nameAr: NAMES.funding[1], value: fac.length ? facVal : null, sign: fac.length ? '+' : '', sub: fac.length ? fac.map((f) => `${f.id} ${f.enabled ? f.status : 'disabled'}`).join(' · ') : 'No facility modeled', level: 'healthy', unknown: !fac.length, count: fac.length, atRisk: 0 },
    { id: 'recovery', name: NAMES.recovery[0], nameAr: NAMES.recovery[1], value: recov.length ? recovVal : null, sign: '+', sub: `${recov.filter((c) => c.eligibility === 'eligible').length} eligible · ${recov.filter((c) => c.eligibility !== 'eligible').length} need evidence`, level: 'healthy', unknown: !recov.length, count: recov.length, atRisk: 0 },
    { id: 'evidence', name: NAMES.evidence[0], nameAr: NAMES.evidence[1], value: null, sign: '', sub: `${state.evidence.length} records · ${state.evidence.filter((e) => e.freshness !== 'current').length} stale`, level: state.evidence.some((e) => e.freshness !== 'current') ? 'watch' : 'healthy', unknown: false, count: state.evidence.length, atRisk: 0 },
    { id: 'depot', name: NAMES.depot[0], nameAr: NAMES.depot[1], value: null, sign: '', sub: 'Draft → Approved → Executed', level: 'healthy', unknown: false, count: 0, atRisk: 0 },
    { id: 'hq', name: NAMES.hq[0], nameAr: NAMES.hq[1], value: null, sign: '', sub: '6 specialists · shared tools', level: 'healthy', unknown: false, count: 6, atRisk: 0 },
    { id: 'lab', name: NAMES.lab[0], nameAr: NAMES.lab[1], value: null, sign: '', sub: run ? run.primary.label : 'Awaiting CORE', level: run?.primary.targetMet ? 'healthy' : run ? 'pressure' : 'watch', unknown: false, count: 0, atRisk: 0 },
  ]
  const packets: PacketVM[] = lines
    .filter((l) => l.day >= day - 4 && l.day <= day + lookahead)
    .map((l) => ({ line: l, progress: Math.max(0, Math.min(1, 1 - (l.day - day) / lookahead)), departed: l.day < day, atRisk: l.amountMinor < 0 && lowAfter(l) < R && l.day >= day, ghost: false }))
  if (withPlan && run) {
    for (const l of planLines(run)) {
      if (l.origin !== 'reinsert' && l.origin !== 'draw' && l.origin !== 'recovery') continue
      if (l.day < day - 4 || l.day > day + lookahead) continue
      packets.push({ line: l, progress: Math.max(0, Math.min(1, 1 - (l.day - day) / lookahead)), departed: l.day < day, atRisk: false, ghost: true })
    }
  }
  return { districts, packets, core: { cash: cur, reserve: R, level: levelOf(cur, R), headroom: cur - R, low: path.low, lowDay: path.lowDay } }
}

export function eventMeta(state: BusinessState, eventId: string | null) {
  if (!eventId) return null
  const e = state.events.find((x) => x.id === eventId)
  if (!e) return null
  return { e, remaining: remainingOf(state, e), eff: effectiveDate(state, e), cp: state.counterparties.find((c) => c.id === e.counterpartyId), evidence: state.evidence.filter((v) => e.evidenceIds.includes(v.id)), settlements: state.settlements.filter((s) => s.eventId === e.id) }
}
