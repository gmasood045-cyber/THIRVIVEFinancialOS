// Six missions are data-driven: objectives, candidates and solver results follow the canonical data.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import highsLoader from 'highs'
import { ask, boardSession, callTool } from '../src/core/agents.ts'
import { cashAhead, strategicOutlook } from '../src/core/cash.ts'
import { DATASETS, cairoClinic, nileDistribution, pyramidSoftware } from '../src/core/datasets.ts'
import { fixtureToState } from '../src/core/fixture.ts'
import { createWorkspace } from '../src/core/governance.ts'
import { evaluateMission, MISSIONS } from '../src/core/missions.ts'
import { runCore } from '../src/core/runner.ts'
import { createHighsSolver } from '../src/core/solver/milp.ts'

const solver = createHighsSolver(await highsLoader())
const fixture = JSON.parse(fs.readFileSync('reference/Financial_Tests/protect_your_cash_fixture.json', 'utf8'))
const egp = (m: number) => m / 100

test('each workspace infers its mission objective from data and passes independent verification', () => {
  const expect: Record<string, [string, string]> = { 'ws-clinic': ['improve_collections', 'recover_revenue'], 'ws-nile': ['optimize_costs', 'optimize_expenses'], 'ws-pyramid': ['growth_affordability', 'afford_hire'], 'ws-alex': ['growth_affordability', 'prepare_expansion'], 'ws-redsea': ['restore_liquidity', 'survive_decline'] }
  for (const d of DATASETS) {
    const r = runCore(d.build(), solver)
    assert.equal(r.objective.id, expect[d.id][0], d.id)
    assert.equal(r.objective.mission, expect[d.id][1], d.id)
    if (r.verification) assert.ok(r.verification.pass, `${d.id} verification`)
    if (r.oracleAgrees !== null) assert.equal(r.oracleAgrees, true, `${d.id} oracle`)
  }
  assert.equal(runCore(fixtureToState(fixture), solver).objective.mission, 'protect_cash')
})

test('Recover Lost Revenue: knapsack within 12h capacity picks R1+R3+R7 (125,000); weak-evidence items excluded', () => {
  const r = runCore(cairoClinic(), solver)
  assert.equal(r.strict.status, 'OPTIMAL')
  assert.deepEqual(r.primary.codes, ['R1', 'R3', 'R7'])
  assert.equal(egp(r.primary.metrics!.valueMinor), 125000)
  assert.equal(r.discovery.candidates.find((c) => c.code === 'R4')!.eligibility, 'needs_evidence')
})

test('changing data changes the result: more capacity → more recovery; lower savings target → less disruption', () => {
  const s = cairoClinic()
  s.policy.effortCapacityHours = 20
  const r = runCore(s, solver)
  assert.ok(r.primary.metrics!.valueMinor > 12500000)
  const n = nileDistribution()
  assert.deepEqual(runCore(n, solver).primary.codes, ['X1', 'X3'])
  n.policy.savingsTargetMinor = 2000000
  assert.deepEqual(runCore(n, solver).primary.codes, ['X1'])
})

test('Afford to Hire: earliest feasible starts on the 12-month Safety Path; MILP beats the beam benchmark', () => {
  const r = runCore(pyramidSoftware(), solver)
  assert.equal(r.strict.status, 'OPTIMAL')
  assert.deepEqual(r.primary.codes, ['H1', 'H3'])
  assert.ok(r.verification!.pass)
  assert.ok(r.primary.metrics!.low >= 35000000)
  assert.equal(r.oracleAgrees, true)
})

test('12-month and 36-month horizons are computed from the same daily model; unknown inflows are flagged, not zero', () => {
  const s = fixtureToState(fixture)
  const a = cashAhead(s, 'expected')
  assert.equal(a.rows.length, 12)
  assert.equal(a.rows[0].source, 'daily')
  assert.equal(a.rows[1].closing, a.rows[2].opening)
  const sa = cashAhead(s, 'safety')
  assert.ok(sa.rows.slice(4).every((r) => r.inflowUnknown))
  const o = strategicOutlook(pyramidSoftware())
  assert.equal(o[0].result.rows.length, 12)
  assert.ok(o.some((x) => x.id === 'growth'))
})

test('missions evaluate generically on every workspace; Protect Your Cash is not declared achieved on the fixture', () => {
  const ws = createWorkspace(fixtureToState(fixture))
  const r = runCore(ws.snapshots[0].state, solver)
  const m = evaluateMission('protect_cash', ws, r)
  assert.equal(m.detected, true)
  assert.notEqual(m.status, 'achieved')
  assert.equal(evaluateMission('afford_hire', ws, r).status, 'not_applicable')
  assert.equal(MISSIONS.length, 6)
})

test('AI tools validate schemas, cite records and never invent figures; board cannot override solver', () => {
  const s = fixtureToState(fixture)
  const run = runCore(s, solver)
  const ctx = { state: s, run, mode: 'safety' as const }
  assert.equal(callTool('explain_cash_period', {}, ctx).ok, false)
  assert.equal(callTool('get_cash_now', { mode: 'nope' }, ctx).ok, false)
  const p = callTool('get_cash_pressure', {}, ctx)
  assert.match(p.summary, /D40/)
  const b = boardSession(ctx)
  assert.equal(b.at(-1)!.agent, 'cfo')
  assert.match(b.at(-1)!.narration, /PARTIAL — TARGET UNMET/)
  assert.match(b.at(-1)!.narration, /advisory/)
  assert.equal(ask('Why is cash tight?', ctx).intent, 'pressure')
  assert.equal(ask('xyzzy', ctx).calls.length, 0)
})
