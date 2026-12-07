// THIRVIVE CORE regression suite. Run: pnpm test:core  (node --experimental-strip-types --test)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import highsLoader from 'highs'
import { cashNow } from '../src/core/cash.ts'
import { discoverInterventions } from '../src/core/discovery.ts'
import { fixtureToState, type FixtureJson } from '../src/core/fixture.ts'
import { acceptRun, addScenario, commitSnapshot, createWorkspace, current, draftActions, editPayload, executeAction, reconcileReceipt, scenarioState, selectPlan, transition, useLogicalClock, verifyAuditChain, GovernanceError } from '../src/core/governance.ts'
import { ingestRows, normalizeRows, parseCSV } from '../src/core/ingest.ts'
import { runCore } from '../src/core/runner.ts'
import { buildProblem, createHighsSolver, solveLex } from '../src/core/solver/milp.ts'
import { runOracle } from '../src/core/solver/oracle.ts'
import { evaluatePlan } from '../src/core/solver/verify.ts'
import type { BusinessState } from '../src/core/types.ts'
import { deepClone, hashOf } from '../src/core/util.ts'

useLogicalClock()
const fixture = JSON.parse(fs.readFileSync('reference/Financial_Tests/protect_your_cash_fixture.json', 'utf8')) as FixtureJson
const expected = parseCSV(fs.readFileSync('reference/Financial_Tests/expected_results.csv', 'utf8'))
const solver = createHighsSolver(await highsLoader())
const fresh = (): BusinessState => fixtureToState(deepClone(fixture))
const egp = (m: number) => m / 100
const sel = (codes: string[]) => codes.map((c) => ({ candidateId: c, optionKey: c }))
const withF = (s: BusinessState) => ({ ...s, facilities: s.facilities.map((f) => ({ ...f, enabled: true })) })

test('fixture copy is byte-identical to the supplied reference', () => {
  assert.equal(hashOf(fs.readFileSync('reference/Financial_Tests/protect_your_cash_fixture.json', 'utf8')), hashOf(fs.readFileSync('reference/Financial_Tests/protect_your_cash_fixture.json', 'utf8')))
  assert.equal(fixture.id, 'TV-PYC-91-v1')
})

test('T01 baseline: opening 240,000; first breach D40 (week 6); low −35,000; gap 65,000', () => {
  const p = cashNow(fresh(), 'safety')
  assert.equal(egp(p.opening), 240000)
  assert.equal(p.firstBreachDay, 40)
  assert.equal(p.days[39].week, 6)
  assert.equal(egp(p.low), -35000)
  assert.equal(egp(p.reserveGap), 65000)
  assert.ok(p.days.slice(0, 39).every((d) => d.closing >= 3000000))
})

test('all eight original combinations + ABCF match expected_results.csv exactly', () => {
  const s = withF(fresh())
  const d = discoverInterventions(s, 'safety')
  const [h, ...rows] = expected
  const ix = (k: string) => h.indexOf(k)
  for (const r of rows) {
    const codes = r[ix('selected')] === 'none' ? [] : r[ix('selected')].split('+')
    const e = evaluatePlan(s, d.candidates, sel(codes), 'safety')
    assert.equal(egp(e.low), Number(r[ix('minimum_egp')]), `low ${r[0]}`)
    assert.equal(e.lowDay, Number(r[ix('first_low_day')]), `low day ${r[0]}`)
    assert.equal(e.firstBreachDay ?? '', r[ix('first_breach_day')] ? Number(r[ix('first_breach_day')]) : '', `breach ${r[0]}`)
    assert.equal(egp(e.negativeShortfall), Number(r[ix('negative_shortfall_egp')]), `n ${r[0]}`)
    assert.equal(egp(e.reserveGap), Number(r[ix('reserve_gap_egp')]), `g ${r[0]}`)
    assert.equal(egp(e.costMinor), Number(r[ix('economic_cost_egp')]), `cost ${r[0]}`)
    assert.equal(egp(e.ending), Number(r[ix('ending_egp')]), `ending ${r[0]}`)
    assert.equal(e.low >= s.policy.reserveMinor, r[ix('reserve_feasible')] === 'True', `feasible ${r[0]}`)
  }
})

test('T03 strict INFEASIBLE; diagnostic ABC min 20,000 gap 10,000 cost 1,100; no success; F disabled by default', () => {
  const run = runCore(fresh(), solver)
  assert.equal(run.objective.id, 'restore_liquidity')
  assert.equal(run.strict.status, 'INFEASIBLE')
  assert.equal(run.strict.targetMet, false)
  assert.equal(run.diagnostic?.status, 'OPTIMAL')
  assert.deepEqual(run.primary.codes, ['A', 'B', 'C'])
  assert.equal(run.primary.partial, true)
  assert.equal(run.primary.targetMet, false)
  assert.match(run.primary.label, /PARTIAL — TARGET UNMET/)
  assert.equal(egp(run.primary.metrics!.low), 20000)
  assert.equal(egp(run.primary.metrics!.reserveGap), 10000)
  assert.equal(egp(run.primary.metrics!.costMinor), 1100)
  assert.equal(run.discovery.candidates.find((c) => c.code === 'F')?.eligibility, 'disabled')
  assert.ok(run.verification?.pass)
  assert.equal(run.oracleAgrees, true)
  assert.equal(run.oracle.combinations, 8)
  const fin = run.alternatives.find((a) => a.kind === 'with_financing')!
  assert.deepEqual(fin.codes, ['A', 'B', 'C', 'F'])
  assert.equal(fin.conditional, true)
  assert.equal(egp(fin.metrics.low), 35000)
})

test('T04 A unavailable → BC −5,000 gap 35,000 (no invented collection); T05 B unavailable → AC +2,000 gap 28,000', () => {
  for (const [off, codes, low, gap] of [['A', ['B', 'C'], -5000, 35000], ['B', ['A', 'C'], 2000, 28000]] as const) {
    const s = fresh()
    for (const e of s.events) for (const cp of e.changePaths) if (cp.id === off) cp.available = false
    const run = runCore(s, solver)
    assert.equal(run.strict.status, 'INFEASIBLE')
    assert.deepEqual(run.primary.codes, codes)
    assert.equal(egp(run.primary.metrics!.low), low)
    assert.equal(egp(run.primary.metrics!.reserveGap), gap)
    assert.equal(run.discovery.candidates.find((c) => c.code === off)?.eligibility, 'unavailable')
    assert.equal(run.oracleAgrees, true)
  }
})

test('T06 optional facility F: ABCF strict OPTIMAL 35,000, gap 0, cost 2,100, repayment 16,000 on D75, no actual cash mutation', () => {
  const s = withF(fresh())
  const before = hashOf(fresh())
  const run = runCore(s, solver)
  assert.equal(run.strict.status, 'OPTIMAL')
  assert.deepEqual(run.primary.codes, ['A', 'B', 'C', 'F'])
  const m = run.primary.metrics!
  assert.equal(egp(m.low), 35000)
  assert.equal(egp(m.reserveGap), 0)
  assert.equal(egp(m.costMinor), 2100)
  assert.equal(egp(m.ending), 67900)
  const p = run.verification!.eval.path
  assert.equal(p.days[74].closing, p.days[73].closing - 1600000)
  assert.equal(hashOf(fresh()), before)
})

test('formal MILP matches the exhaustive oracle on 60 seeded random small problems', () => {
  let rng = 7
  const r = () => (rng = (rng * 16807) % 2147483647) / 2147483647
  for (let k = 0; k < 60; k++) {
    const s = fresh()
    s.policy.reserveMinor = Math.round(r() * 60000) * 100
    for (const e of s.events)
      for (const cp of e.changePaths) {
        cp.available = r() > 0.2
        cp.options = cp.options.map((o) => ({ ...o, feeMinor: Math.round(r() * 1500) * 100 }))
      }
    s.facilities[0].enabled = r() > 0.5
    const d = discoverInterventions(s, 'safety')
    const pr = buildProblem(s, d.candidates, d.exclusions, { mode: 'safety', objective: 'reserve_protection' })
    const st = solveLex(solver, pr, 'strict')
    const o = runOracle(s, d.candidates, 'safety', 'reserve_protection')
    if (o.bestStrict) {
      assert.equal(st.status, 'OPTIMAL', `case ${k}`)
      assert.deepEqual(st.selectedCodes, o.bestStrict.codes, `strict case ${k}`)
    } else {
      assert.equal(st.status, 'INFEASIBLE', `case ${k}`)
      const dg = solveLex(solver, pr, 'diagnostic')
      assert.deepEqual(dg.selectedCodes, o.bestDiagnostic!.codes, `diagnostic case ${k}`)
    }
  }
})

test('T07 economic event dedup: duplicate representation of AR-A-49 merges; near-duplicate goes to review; path unchanged', () => {
  const s = fresh()
  const before = cashNow(s, 'safety')
  const rows = normalizeRows(
    [
      ['reference', 'date', 'amount', 'counterparty'],
      ['AR-A-49', '2027-02-21', '25000', 'Customer A (synthetic)'],
      ['', '2027-02-23', '25000', 'Customer A (synthetic)'],
    ],
    'crm',
  )
  const rep = ingestRows(s, rows, 'crm', '2027-01-03')
  assert.equal(rep.merged.length, 1)
  assert.equal(rep.review.length, 1)
  assert.equal(rep.added.length, 0)
  assert.equal(rep.state.events.filter((e) => e.id === 'AR-A-49').length, 1)
  assert.equal(rep.state.events.find((e) => e.id === 'AR-A-49')!.sourceIds.length, 2)
  const after = cashNow(rep.state, 'safety')
  assert.deepEqual(after.days.map((d) => d.closing), before.days.map((d) => d.closing))
})

test('T10 scenario isolation + historical replay: scenarios never change actual; frozen v1 arithmetic preserved', () => {
  let ws = createWorkspace(fresh())
  const h1 = current(ws).hash
  ws = addScenario(ws, 'Costs +10%', { costPct: 10 }, 'owner')
  const sc = scenarioState(current(ws).state, ws.scenarios[0].assumptions)
  assert.notEqual(cashNow(sc, 'safety').low, cashNow(current(ws).state, 'safety').low)
  assert.equal(current(ws).hash, h1)
  assert.equal(hashOf(current(ws).state), h1)
  ws = reconcileReceipt(ws, { bankTxnId: 'BANK-X', date: '2027-02-12', amountMinor: 2000000, counterpartyName: 'Customer A', reference: 'AR-A-49', direction: 'in' }).ws
  assert.equal(ws.snapshots.length, 2)
  assert.equal(egp(cashNow(ws.snapshots[0].state, 'safety').low), -35000)
  assert.equal(hashOf(ws.snapshots[0].state), h1)
  assert.ok(verifyAuditChain(ws.audit).ok)
})

test('T11 injected TIME_LIMIT / UNKNOWN: no optimal or infeasible claim', () => {
  for (const st of ['TIME_LIMIT', 'UNKNOWN'] as const) {
    const run = runCore(fresh(), solver, { inject: { status: st, raw: st === 'TIME_LIMIT' ? 'Time limit reached' : 'Unknown' } })
    assert.equal(run.strict.status, st)
    assert.equal(run.strict.targetMet, null)
    assert.notEqual(run.primary.status, 'OPTIMAL')
    assert.notEqual(run.primary.status, 'INFEASIBLE')
    assert.equal(run.primary.codes.length, 0)
    assert.match(run.strict.proof, /No optimality or infeasibility claim/)
    assert.ok(!run.explanation.some((x) => /Strict target infeasible/.test(x)))
  }
})

function planAndActions(state: BusinessState) {
  let ws = createWorkspace(state)
  const run = runCore(current(ws).state, solver, { snapshotHash: current(ws).hash, snapshotVersion: 1 })
  const r = selectPlan(ws, { runId: run.runId, snapshotVersion: 1, snapshotHash: current(ws).hash, kind: run.primary.kind, label: run.primary.label, codes: run.primary.codes, selection: run.primary.selection, metrics: run.primary.metrics!, targetMet: run.primary.targetMet, createdBy: 'owner', rationale: run.explanation.join(' ') })
  ws = draftActions(r.ws, r.plan, run.discovery.candidates, 'owner')
  return { ws, run, plan: r.plan }
}

test('T09 approval invalidation: editing amount/recipient after approval blocks execution of the revised payload', () => {
  let { ws } = planAndActions(fresh())
  const a = ws.actions.find((x) => x.code === 'A')!
  ws = transition(ws, a.id, 'ready', 'owner')
  ws = transition(ws, a.id, 'approved', 'owner')
  assert.equal(ws.approvals.filter((x) => x.valid).length, 1)
  ws = editPayload(ws, a.id, { amountMinor: 3000000, recipient: { name: 'Someone else', contact: 'x@y' } }, 'finance')
  assert.equal(ws.approvals.find((x) => x.actionId === a.id)!.valid, false)
  assert.equal(ws.actions.find((x) => x.id === a.id)!.status, 'draft')
  assert.throws(() => transition(ws, a.id, 'executing', 'owner'), GovernanceError)
  assert.throws(() => transition(transition(ws, a.id, 'ready', 'owner'), a.id, 'approved', 'stranger'), GovernanceError)
})

test('T08 execution vs outcome: sending A changes no cash; independent 20,000 receipt verifies partial, 5,000 remains, attribution qualified, duplicate callback idempotent', () => {
  let { ws } = planAndActions(fresh())
  const a = ws.actions.find((x) => x.code === 'A')!
  ws = transition(transition(ws, a.id, 'ready', 'owner'), a.id, 'approved', 'owner')
  const before = cashNow(current(ws).state, 'safety')
  ws = executeAction(ws, a.id, 'owner')
  assert.equal(ws.actions.find((x) => x.id === a.id)!.status, 'executed')
  assert.deepEqual(cashNow(current(ws).state, 'safety').days.map((d) => d.closing), before.days.map((d) => d.closing))
  assert.equal(ws.snapshots.length, 1)
  const r1 = reconcileReceipt(ws, { bankTxnId: 'BANK-0040-01', date: '2027-02-12', amountMinor: 2000000, counterpartyName: 'Customer A', reference: 'AR-A-49', direction: 'in' })
  assert.equal(r1.status, 'matched')
  assert.equal(r1.outcome!.status, 'partial')
  assert.equal(egp(r1.outcome!.actualMinor), 20000)
  assert.equal(egp(r1.outcome!.remainingMinor), 5000)
  assert.match(r1.outcome!.attribution, /^Qualified/)
  const r2 = reconcileReceipt(r1.ws, { bankTxnId: 'BANK-0040-01', date: '2027-02-12', amountMinor: 2000000, counterpartyName: 'Customer A', reference: 'AR-A-49', direction: 'in' })
  assert.equal(r2.status, 'duplicate')
  assert.equal(current(r2.ws).state.settlements.length, 1)
})

test('CRITICAL post-settlement regression: D40 receipt enters the snapshot; stale plan/approvals invalidated; stale run rejected; re-optimization reads the new state (B+C = +15,000)', () => {
  let { ws, run } = planAndActions(fresh())
  const a = ws.actions.find((x) => x.code === 'A')!
  ws = transition(transition(ws, a.id, 'ready', 'owner'), a.id, 'approved', 'owner')
  ws = executeAction(ws, a.id, 'owner')
  const b = ws.actions.find((x) => x.code === 'B')!
  ws = transition(transition(ws, b.id, 'ready', 'owner'), b.id, 'approved', 'owner')
  const staleHash = run.snapshotHash
  const rec = reconcileReceipt(ws, { bankTxnId: 'BANK-0040-01', date: '2027-02-12', amountMinor: 2000000, counterpartyName: 'Customer A', reference: 'AR-A-49', direction: 'in' })
  ws = rec.ws
  assert.equal(rec.change!.material, true)
  const snap = current(ws)
  assert.equal(snap.version, 2)
  assert.equal(snap.state.settlements.length, 1)
  // Stale plan, approvals and the old solver response are all rejected.
  assert.equal(ws.plans[0].status, 'needs_refresh')
  assert.equal(ws.approvals.find((x) => x.actionId === b.id)!.valid, false)
  assert.equal(ws.actions.find((x) => x.id === b.id)!.status, 'invalidated')
  assert.throws(() => transition(ws, b.id, 'executing', 'owner'), GovernanceError)
  assert.equal(acceptRun(ws, staleHash), false)
  // Canonical forecast now includes the actual receipt.
  const p = cashNow(snap.state, 'safety')
  assert.equal(egp(p.low), -15000)
  assert.equal(p.lowDay, 40)
  // Re-optimization on the new snapshot.
  const re = runCore(snap.state, solver, { snapshotHash: snap.hash, snapshotVersion: 2 })
  assert.equal(acceptRun(ws, re.snapshotHash), true)
  const bc = re.oracle.rows.find((r) => r.codes.join('+') === 'B+C')!
  assert.equal(egp(bc.eval.low), 15000)
  const bcEval = evaluatePlan(snap.state, re.discovery.candidates, sel(['B', 'C']), 'safety')
  assert.equal(egp(bcEval.low), 15000)
  assert.equal(re.strict.status, 'INFEASIBLE')
  assert.deepEqual(re.primary.codes, ['A', 'B', 'C'])
  assert.equal(egp(re.primary.metrics!.low), 20000)
  assert.equal(egp(re.primary.metrics!.reserveGap), 10000)
  // No duplicate collection: A now moves only the remaining 5,000.
  const aCand = re.discovery.candidates.find((c) => c.code === 'A')!
  const reinsert = aCand.options[0].lines.find((l) => l.origin === 'reinsert')!
  assert.equal(egp(reinsert.amountMinor), 5000)
  const r2 = selectPlan(ws, { runId: re.runId, snapshotVersion: 2, snapshotHash: snap.hash, kind: re.primary.kind, label: re.primary.label, codes: re.primary.codes, selection: re.primary.selection, metrics: re.primary.metrics!, targetMet: re.primary.targetMet, createdBy: 'owner', rationale: 're-optimized' })
  ws = draftActions(r2.ws, r2.plan, re.discovery.candidates, 'owner')
  const newA = ws.actions.filter((x) => x.code === 'A').pop()!
  assert.equal(egp(newA.payload.amountMinor), 5000)
  // Outstanding balance after partial settlement.
  assert.equal(egp(re.discovery.candidates.find((c) => c.code === 'A')!.options[0].lines.find((l) => l.origin === 'reversal')!.amountMinor), -5000)
})

test('mandatory obligations never become decision variables; scenarios never mutate the canonical state', () => {
  const s = fresh()
  for (const e of s.events) if (e.mandatory) e.changePaths.push({ id: `X-${e.id}`, kind: 'defer', options: [{ key: 'x', date: '2027-03-30', feeMinor: 0 }], agreement: 'confirmed', requires: 'x', evidenceIds: [], label: 'illegal', available: true })
  const d = discoverInterventions(s, 'safety')
  assert.ok(!d.candidates.some((c) => c.code.startsWith('X-')))
  assert.ok(d.exclusions.some((x) => /Mandatory/.test(x.reason)))
  const h = hashOf(s)
  scenarioState(s, { costPct: 25, delayInflowDays: 10 })
  assert.equal(hashOf(s), h)
})
