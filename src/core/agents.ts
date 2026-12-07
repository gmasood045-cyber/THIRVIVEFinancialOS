// Shared AI tool architecture (modules 23, 24, 31). Six specialists use ONE tool registry over the canonical
// model and CORE results. Tools are deterministic and cite record IDs; narration is template-based and labeled.
// A provider adapter allows an authorized LLM to replace narration later — it can never replace tool results.
import { balanceOn, cashNow } from './cash.ts'
import { chainReaction, dataHealth, why } from './intel.ts'
import type { CoreRun } from './runner.ts'
import { scenarioState, type ScenarioAssumptions } from './governance.ts'
import type { BusinessState, Minor, PathMode } from './types.ts'
import { fmtMoney } from './util.ts'

export interface ToolSchema {
  name: string
  description: string
  input: Record<string, { type: 'string' | 'number' | 'boolean'; required?: boolean; enum?: string[] }>
  scope: 'read' | 'simulate' | 'draft'
}

export interface ToolCtx {
  state: BusinessState
  run: CoreRun | null
  mode: PathMode
}
export interface ToolResult {
  tool: string
  input: Record<string, unknown>
  ok: boolean
  summary: string
  data: unknown
  citations: string[]
  ms: number
}

export const TOOLS: ToolSchema[] = [
  { name: 'get_cash_now', description: 'Current and 13-week cash position on a path', input: { mode: { type: 'string', enum: ['safety', 'expected'] } }, scope: 'read' },
  { name: 'get_cash_pressure', description: 'First breach, low point, reserve gap', input: {}, scope: 'read' },
  { name: 'explain_cash_period', description: 'Accounting attribution of a day balance', input: { day: { type: 'number', required: true } }, scope: 'read' },
  { name: 'list_cash_events', description: 'Dated events in a day window', input: { from: { type: 'number' }, to: { type: 'number' } }, scope: 'read' },
  { name: 'get_evidence', description: 'Evidence records for an event', input: { eventId: { type: 'string', required: true } }, scope: 'read' },
  { name: 'get_data_health', description: 'Missing, stale, conflicting and estimated data by decision impact', input: {}, scope: 'read' },
  { name: 'list_recoverable_items', description: 'Eligible recovery interventions and leakage', input: {}, scope: 'read' },
  { name: 'preview_recovery_impact', description: 'Projected low if a candidate succeeds (conditional)', input: { code: { type: 'string', required: true } }, scope: 'simulate' },
  { name: 'create_scenario', description: 'Private hypothetical branch (never mutates actual)', input: { inflowPct: { type: 'number' }, costPct: { type: 'number' }, delayInflowDays: { type: 'number' } }, scope: 'simulate' },
  { name: 'compare_scenarios', description: 'Compare CORE alternatives', input: {}, scope: 'read' },
  { name: 'optimize_plan', description: 'Return the formal HiGHS MILP result (status, gap, verification)', input: {}, scope: 'read' },
  { name: 'stress_test', description: 'Deterministic shocks and seeded Monte Carlo of the primary plan', input: {}, scope: 'simulate' },
  { name: 'chain_reaction', description: 'Exact model deltas of one event', input: { eventId: { type: 'string', required: true } }, scope: 'read' },
  { name: 'draft_reminder', description: 'Draft (not send) a collection reminder', input: { eventId: { type: 'string', required: true } }, scope: 'draft' },
  { name: 'prepare_invoice', description: 'Draft (not send) an invoice for a leakage item', input: { code: { type: 'string', required: true } }, scope: 'draft' },
  { name: 'request_supplier_change', description: 'Draft (not send) a supplier terms request', input: { eventId: { type: 'string', required: true } }, scope: 'draft' },
]

export function validateInput(schema: ToolSchema, input: Record<string, unknown>): string[] {
  const errs: string[] = []
  for (const [k, d] of Object.entries(schema.input)) {
    const v = input[k]
    if (v === undefined) {
      if (d.required) errs.push(`${k} is required`)
      continue
    }
    if (typeof v !== d.type) errs.push(`${k} must be ${d.type}`)
    if (d.enum && !d.enum.includes(String(v))) errs.push(`${k} must be one of ${d.enum.join(', ')}`)
  }
  for (const k of Object.keys(input)) if (!schema.input[k]) errs.push(`unknown field ${k}`)
  return errs
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export function callTool(name: string, input: Record<string, unknown>, ctx: ToolCtx): ToolResult {
  const t0 = now()
  const schema = TOOLS.find((t) => t.name === name)
  const done = (ok: boolean, summary: string, data: unknown, citations: string[] = []): ToolResult => ({ tool: name, input, ok, summary, data, citations, ms: now() - t0 })
  if (!schema) return done(false, `Unknown tool ${name}`, null)
  const errs = validateInput(schema, input)
  if (errs.length) return done(false, `Rejected: ${errs.join('; ')}`, null)
  const s = ctx.state
  const f = (m: Minor | null) => fmtMoney(m)
  const mode = (input.mode as PathMode) ?? ctx.mode
  const p = cashNow(s, mode)
  switch (name) {
    case 'get_cash_now':
      return done(true, `Cash today ${f(p.opening)}; ${mode} low ${f(p.low)} on D${p.lowDay}; ending ${f(p.ending)}.`, { opening: p.opening, low: p.low, lowDay: p.lowDay, ending: p.ending }, ['ACC'])
    case 'get_cash_pressure':
      return done(true, p.firstBreachDay ? `First reserve breach D${p.firstBreachDay} (week ${Math.ceil(p.firstBreachDay / 7)}); low ${f(p.low)} D${p.lowDay}; reserve gap ${f(p.reserveGap)}.` : `No reserve breach in 13 weeks; low ${f(p.low)}.`, { firstBreachDay: p.firstBreachDay, low: p.low, gap: p.reserveGap }, p.days[p.lowDay - 1]?.lineIds ?? [])
    case 'explain_cash_period': {
      const w = why(s, mode, Number(input.day))
      return done(true, `D${w.day}: opening ${f(w.opening)} + inflows ${f(w.inflows)} − outflows ${f(w.outflows)} = ${f(w.closing)}. ${w.windowDrivers.length} drivers in the prior 14 days.`, w, w.windowDrivers.map((d) => d.id))
    }
    case 'list_cash_events': {
      const from = Number(input.from ?? 1)
      const to = Number(input.to ?? 91)
      const ls = p.lines.filter((l) => l.day >= from && l.day <= to)
      return done(true, `${ls.length} counted lines D${from}–D${to}.`, ls, ls.map((l) => l.eventId ?? l.id))
    }
    case 'get_evidence': {
      const e = s.events.find((x) => x.id === input.eventId)
      if (!e) return done(false, `No event ${input.eventId}`, null)
      const ev = s.evidence.filter((x) => e.evidenceIds.includes(x.id))
      return done(true, `${e.id}: ${ev.map((x) => `${x.type} · ${x.freshness} · ${x.confidence}`).join('; ') || 'no evidence attached'}.`, ev, ev.map((x) => x.id))
    }
    case 'get_data_health': {
      const d = dataHealth(s)
      return done(true, `${d.findings.length} findings; known ${d.score.known}%, missing ${d.score.missing}%, stale ${d.score.stale}%, conflicting ${d.score.conflicting}%.`, d, d.findings.map((x) => x.id))
    }
    case 'list_recoverable_items': {
      const c = (ctx.run?.discovery.candidates ?? []).filter((x) => x.kind === 'recover')
      return done(true, c.length ? c.map((x) => `${x.code} (${x.eligibility})`).join(', ') : 'No recovery candidates.', c.map((x) => ({ code: x.code, eligibility: x.eligibility, reasons: x.reasons })), c.map((x) => x.code))
    }
    case 'preview_recovery_impact': {
      const c = ctx.run?.discovery.candidates.find((x) => x.code === input.code)
      if (!c) return done(false, `No candidate ${input.code}`, null)
      const q = cashNow(s, mode, c.options[0].lines)
      return done(true, `If ${c.code} succeeds (conditional), low moves ${f(p.low)} → ${f(q.low)}. Eligibility: ${c.eligibility}.`, { before: p.low, after: q.low }, [c.code, ...c.evidenceIds])
    }
    case 'create_scenario': {
      const a: ScenarioAssumptions = { inflowPct: input.inflowPct as number | undefined, costPct: input.costPct as number | undefined, delayInflowDays: input.delayInflowDays as number | undefined }
      const q = cashNow(scenarioState(s, a), mode)
      return done(true, `Hypothetical branch: low ${f(p.low)} → ${f(q.low)} (actual records unchanged).`, { before: p.low, after: q.low, breach: q.firstBreachDay }, [])
    }
    case 'compare_scenarios': {
      const alts = ctx.run?.alternatives ?? []
      return done(true, alts.map((a) => `${a.label}: ${a.codes.join('+') || '—'} low ${f(a.metrics.low)}, cost ${f(a.metrics.costMinor)}`).join(' | '), alts, alts.map((a) => a.id))
    }
    case 'optimize_plan': {
      const r = ctx.run
      if (!r) return done(false, 'No CORE run available yet.', null)
      return done(true, `${r.engine.name}: strict ${r.strict.status}${r.diagnostic ? `, diagnostic ${r.diagnostic.status}` : ''}. ${r.primary.label}: ${r.primary.codes.join('+') || 'no action'}${r.primary.metrics ? `, low ${f(r.primary.metrics.low)}, gap ${f(r.primary.metrics.reserveGap)}` : ''}. Independent verification ${r.verification?.pass ? 'passed' : 'not available'}; oracle ${r.oracleAgrees === null ? 'n/a' : r.oracleAgrees ? 'agrees' : 'DISAGREES'}.`, { strict: r.strict.status, primary: r.primary }, [r.runId])
    }
    case 'stress_test': {
      const r = ctx.run
      if (!r?.stress) return done(false, 'No stress results (no plan).', null)
      const worst = r.stress.rows.reduce((a, b) => (b.planLow < a.planLow ? b : a))
      return done(true, `Worst shock "${worst.label}": plan low ${f(worst.planLow)}. Monte Carlo (${r.monteCarlo?.sims} seeded sims, assumed distributions): P5 ${f(r.monteCarlo?.p5 ?? null)}, P(breach) ${Math.round((r.monteCarlo?.pBreach ?? 0) * 100)}%.`, r.stress, r.stress.rows.map((x) => x.id))
    }
    case 'chain_reaction': {
      const c = chainReaction(s, mode, String(input.eventId))
      return c ? done(true, c.narrative, c, [c.eventId, ...c.evidence]) : done(false, `No event ${input.eventId}`, null)
    }
    case 'draft_reminder':
    case 'request_supplier_change': {
      const e = s.events.find((x) => x.id === input.eventId)
      if (!e) return done(false, `No event ${input.eventId}`, null)
      return done(true, `Draft prepared for ${e.id} (${f(e.amountMinor)}). Drafts are never sent without approval.`, { eventId: e.id }, [e.id])
    }
    case 'prepare_invoice': {
      const l = s.leakage.find((x) => x.id === input.code)
      return l ? done(true, `Invoice draft for ${l.label} ${f(l.amountMinor)} (${l.status}).`, l, [l.id, ...l.evidenceIds]) : done(false, `No leakage item ${input.code}`, null)
    }
  }
  return done(false, 'Not implemented', null)
}

export type AgentId = 'cfo' | 'guardian' | 'recovery' | 'detective' | 'architect' | 'operations'
export interface Specialist {
  id: AgentId
  name: string
  nameAr: string
  role: string
  color: string
  tools: string[]
}
export const SPECIALISTS: Specialist[] = [
  { id: 'cfo', name: 'AI CFO', nameAr: 'المدير المالي الذكي', role: 'Summarizes objective, trade-offs and decision', color: '#65DDE6', tools: ['get_cash_now', 'optimize_plan', 'compare_scenarios'] },
  { id: 'guardian', name: 'Cash Guardian', nameAr: 'حارس النقد', role: 'Cash resilience, reserve, mandatory outflows', color: '#35CDA2', tools: ['get_cash_pressure', 'explain_cash_period', 'list_cash_events'] },
  { id: 'recovery', name: 'Recovery Specialist', nameAr: 'أخصائي الاسترداد', role: 'Receivable eligibility, timing and evidence', color: '#E8B75A', tools: ['list_recoverable_items', 'preview_recovery_impact', 'get_evidence', 'draft_reminder', 'prepare_invoice'] },
  { id: 'detective', name: 'Risk Detective', nameAr: 'محقق المخاطر', role: 'Evidence, data health, conflicts, stress', color: '#EF6969', tools: ['get_data_health', 'stress_test', 'get_evidence'] },
  { id: 'architect', name: 'Strategy Architect', nameAr: 'مهندس الاستراتيجية', role: 'Scenarios, optimization, challenger', color: '#8FA8FF', tools: ['optimize_plan', 'compare_scenarios', 'create_scenario', 'chain_reaction'] },
  { id: 'operations', name: 'Operations Partner', nameAr: 'شريك العمليات', role: 'Continuity, supplier terms, action feasibility', color: '#F08B46', tools: ['request_supplier_change', 'list_cash_events'] },
]

export interface BoardStep {
  agent: AgentId
  kind: 'investigate' | 'solve' | 'challenge' | 'dissent' | 'recommend'
  tool: ToolResult | null
  narration: string
}

/** Mathematical AI Board as executable steps: each thunk performs its tool call when run (real execution order). */
export function boardSteps(ctx: ToolCtx): { agent: AgentId; kind: BoardStep['kind']; label: string; run: () => BoardStep }[] {
  const r = ctx.run
  const t = (agent: AgentId, kind: BoardStep['kind'], label: string, tool: string, input: Record<string, unknown>, narr: (x: ToolResult) => string) => ({ agent, kind, label, run: (): BoardStep => {
    const res = callTool(tool, input, ctx)
    return { agent, kind, tool: res, narration: narr(res) }
  } })
  const steps = [
    t('guardian', 'investigate', 'Checking cash pressure', 'get_cash_pressure', {}, (x) => `Pressure check — ${x.summary} Payroll, tax and operating obligations stay fixed.`),
    t('detective', 'investigate', 'Reviewing evidence & data health', 'get_data_health', {}, (x) => `Evidence review — ${x.summary}`),
    t('recovery', 'investigate', 'Listing recoverable items', 'list_recoverable_items', {}, (x) => `Recoverable items — ${x.summary}`),
    t('architect', 'solve', 'Requesting formal HiGHS solve', 'optimize_plan', {}, (x) => `Formal solve — ${x.summary}`),
  ]
  if (r?.stress) steps.push(t('detective', 'challenge', 'Stress-testing the plan', 'stress_test', {}, (x) => `Challenge: is the plan robust? ${x.summary}`))
  const sup = r?.primary.selection.map((s) => r.discovery.candidates.find((c) => c.id === s.candidateId)).find((c) => c?.kind === 'protect')
  if (sup) steps.push({ agent: 'operations', kind: 'dissent', label: 'Assessing supplier relationship', run: () => ({ agent: 'operations', kind: 'dissent', tool: null, narration: `Advisory dissent: ${sup.code} relies on supplier goodwill (${sup.agreement}). Relationship risk is real but outside the cash model — the solver result stands; the owner decides.` }) })
  steps.push(t('architect', 'challenge', 'Comparing alternatives', 'compare_scenarios', {}, (x) => `Alternatives considered — ${x.summary}`))
  steps.push({ agent: 'cfo', kind: 'recommend', label: 'Summarizing decision', run: () => {
    const m = r?.primary.metrics
    return { agent: 'cfo', kind: 'recommend', tool: null, narration: r ? `${r.primary.label}. ${r.primary.codes.join(' + ') || 'No action'}${m ? `: low ${fmtMoney(m.low)}, cost ${fmtMoney(m.costMinor)}${m.reserveGap ? `, remaining reserve gap ${fmtMoney(m.reserveGap)}` : ''}` : ''}. Board opinions are advisory; they do not change the mathematical result or approve anything.` : 'No CORE run yet.' }
  } })
  return steps
}

export function boardSession(ctx: ToolCtx): BoardStep[] {
  return boardSteps(ctx).map((s) => s.run())
}

export interface AskAnswer {
  question: string
  intent: string
  agent: AgentId
  calls: ToolResult[]
  answer: string
  narration: 'deterministic'
}

const INTENTS: { id: string; agent: AgentId; re: RegExp; tool: string; input?: (q: string, ctx: ToolCtx) => Record<string, unknown> }[] = [
  { id: 'pressure', agent: 'guardian', re: /why|tight|short|low|dip|buffer|reserve|breach|لماذا|ضيق|احتياطي/i, tool: 'get_cash_pressure' },
  { id: 'optimize', agent: 'architect', re: /best|option|optimi|plan|what can i|solve|أفضل|خطة/i, tool: 'optimize_plan' },
  { id: 'recover', agent: 'recovery', re: /owed|recover|collect|overdue|leak|مستحق|تحصيل/i, tool: 'list_recoverable_items' },
  { id: 'health', agent: 'detective', re: /missing|stale|health|evidence|data|بيانات|ناقص/i, tool: 'get_data_health' },
  { id: 'stress', agent: 'detective', re: /stress|risk|robust|worst|مخاطر/i, tool: 'stress_test' },
  { id: 'scenario', agent: 'architect', re: /what if|late|scenario|decline|drop|ماذا لو/i, tool: 'create_scenario', input: (q) => (/decline|drop|fall/i.test(q) ? { inflowPct: -30 } : /cost/i.test(q) ? { costPct: 10 } : { delayInflowDays: 14 }) },
  { id: 'compare', agent: 'cfo', re: /compare|alternative|trade.?off|مقارنة/i, tool: 'compare_scenarios' },
  { id: 'payroll', agent: 'guardian', re: /payroll|salar|wage|رواتب/i, tool: 'list_cash_events' },
  { id: 'cash', agent: 'cfo', re: /cash|balance|how much|spend|afford|نقد|رصيد/i, tool: 'get_cash_now' },
]

export function ask(question: string, ctx: ToolCtx): AskAnswer {
  const hit = INTENTS.find((i) => i.re.test(question))
  if (!hit) return { question, intent: 'unknown', agent: 'cfo', calls: [], answer: 'I cannot conclude that from your financial model. Try: why is cash tight, what are my best options, what is owed to me, what is missing, what if customers pay late.', narration: 'deterministic' }
  const calls = [callTool(hit.tool, hit.input ? hit.input(question, ctx) : {}, ctx)]
  if (hit.id === 'payroll') {
    const p = cashNow(ctx.state, ctx.mode)
    const pay = p.lines.filter((l) => l.category === 'payroll' && l.amountMinor < 0)
    const first = pay[0]
    return { question, intent: hit.id, agent: hit.agent, calls, answer: first ? `Next payroll ${fmtMoney(-first.amountMinor)} on ${first.date} [${first.eventId}]. Balance after it: ${fmtMoney(balanceOn(p, first.day))} (${ctx.mode} path), ${balanceOn(p, first.day) >= ctx.state.policy.reserveMinor ? 'above' : 'below'} the reserve.` : 'No payroll found in the model — unknown, not zero.', narration: 'deterministic' }
  }
  if (hit.id === 'pressure') calls.push(callTool('explain_cash_period', { day: cashNow(ctx.state, ctx.mode).lowDay }, ctx))
  return { question, intent: hit.id, agent: hit.agent, calls, answer: calls.map((c) => c.summary).join(' '), narration: 'deterministic' }
}

/** Replaceable narration provider. The default is deterministic; a live LLM requires a server-side key. */
export interface NarrationProvider {
  id: string
  label: string
  live: boolean
  available: boolean
  narrate(answer: AskAnswer): Promise<string>
}
export const deterministicProvider: NarrationProvider = { id: 'deterministic', label: 'Deterministic tool narration (no LLM)', live: false, available: true, narrate: async (a) => a.answer }
export const externalLLMProvider: NarrationProvider = { id: 'external-llm', label: 'External LLM (requires authorized server-side key)', live: true, available: false, narrate: async () => Promise.reject(new Error('No authorized LLM provider configured. THIRVIVE never fabricates live LLM responses.')) }
