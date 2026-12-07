// End-to-end governance loop through the real UI on the mandatory fixture TV-PYC-91-v1.
// select ABC → ready → approve → execute → D40 bank receipt 20,000 → duplicate callback → assertions.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const BASE = process.env.BASE ?? 'http://localhost:3000'
const out = process.argv[2] ?? 'submission/logs/e2e-flow.json'
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const logs = []
page.on('console', (m) => m.type() === 'error' && logs.push(m.text().slice(0, 300)))
page.on('pageerror', (e) => logs.push('pageerror ' + String(e).slice(0, 300)))
const S = (fn) => page.evaluate(`(${fn})(window.__thirvive.getState())`)
const waitRun = async () => {
  for (let i = 0; i < 120; i++) {
    const ok = await S((s) => { const ws = s.workspaces[s.activeId]; const h = ws.snapshots[ws.snapshots.length - 1].hash; return !!s.runs[h] })
    if (ok) return
    await page.waitForTimeout(500)
  }
  throw new Error('run timeout')
}
const steps = []
const check = (name, pass, detail) => { steps.push({ name, pass: !!pass, detail }); console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(detail)) }
const t0 = Date.now()
await page.goto(BASE + '/missions/protect_cash?nogl=1')
await page.evaluate(() => localStorage.clear())
await page.goto(BASE + '/missions/protect_cash?nogl=1')
await waitRun()
const r0 = await S((s) => { const ws = s.workspaces[s.activeId]; const r = s.runs[ws.snapshots.at(-1).hash]; return { codes: r.primary.codes, low: r.primary.metrics.low, status: r.strict.status, label: r.primary.label, oracle: r.oracleAgrees } })
check('Fixture strict INFEASIBLE; diagnostic ABC low 20,000; oracle agrees', r0.status === 'INFEASIBLE' && r0.codes.join('') === 'ABC' && r0.low === 2000000 && r0.oracle, r0)
await page.getByRole('button', { name: /Select CORE plan A\+B\+C/ }).click()
await page.waitForTimeout(500)
const p1 = await S((s) => { const ws = s.workspaces[s.activeId]; return { plans: ws.plans.map((p) => [p.id, p.status, p.targetMet]), actions: ws.actions.map((a) => [a.id, a.code, a.payload.amountMinor, a.status]) } })
check('Plan selected as diagnostic (target unmet) with 3 drafted actions', p1.plans.length === 1 && p1.plans[0][2] === false && p1.actions.length === 3, p1)
await page.goto(BASE + '/ops/actions?nogl=1')
for (const label of ['Mark ready', 'Approve exact payload']) {
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: label }).first().click()
    await page.waitForTimeout(250)
  }
}
const card = (id) => page.locator('div.rounded-xl', { has: page.getByText(new RegExp('^' + id + ' · ')) })
await card('ACT-1').getByRole('button', { name: 'Execute (prototype channel)' }).click()
await page.waitForTimeout(300)
const p2 = await S((s) => { const ws = s.workspaces[s.activeId]; return { actions: ws.actions.map((a) => [a.id, a.code, a.status]), approvals: ws.approvals.map((a) => [a.id, a.actionId, a.valid]), outbox: ws.outbox.length, settlements: ws.snapshots.at(-1).state.settlements.length } })
check('All 3 approved; A (collection request) executed via prototype channel; executed ≠ achieved (no settlement yet)', p2.actions[0][2] === 'executed' && p2.actions.slice(1).every((x) => x[2] === 'approved') && p2.outbox === 1 && p2.settlements === 0, p2)
await page.goto(BASE + '/ops/outcomes?nogl=1')
await page.getByRole('button', { name: 'Post receipt' }).click()
await page.waitForTimeout(600)
await page.getByRole('button', { name: 'Replay same callback' }).click()
await page.waitForTimeout(600)
await waitRun()
const p3 = await S((s) => {
  const ws = s.workspaces[s.activeId]; const snap = ws.snapshots.at(-1); const r = s.runs[snap.hash]
  const bc = r.alternatives.find((a) => a.codes.join('') === 'BC')
  return {
    version: snap.version, settlements: snap.state.settlements.map((x) => [x.eventId, x.amountMinor, x.bankTxnId]),
    outcomes: ws.outcomes.map((o) => [o.id, o.status, o.actualMinor, o.remainingMinor]),
    plans: ws.plans.map((p) => [p.id, p.status, p.staleReason ?? '']),
    reopt: ws.reopt.map((x) => ({ material: x.material, invalidatedPlans: x.invalidatedPlans, invalidatedApprovals: x.invalidatedApprovals })),
    approvals: ws.approvals.map((a) => [a.id, a.valid]),
    run: { snapshotHash: r.snapshotHash === snap.hash, baselineLow: r.alternatives.find((a) => a.id === 'baseline')?.metrics.low, codes: r.primary.codes, low: r.primary.metrics.low, status: r.strict.status },
    auditOk: (() => { let prev = '0'.repeat(64); return ws.audit.every((e) => { const ok = e.prevHash === prev; prev = e.hash; return ok }) })(),
    memory: ws.memory.length, rejected: s.solver.rejected,
  }
})
check('Receipt reconciled once (duplicate callback ignored)', p3.settlements.length === 1 && p3.settlements[0][1] === 2000000, p3.settlements)
check('Outstanding balance on AR-A-49 = 5,000 (partial)', p3.outcomes.length === 1 && p3.outcomes[0][3] === 500000 && p3.outcomes[0][1] === 'partial', p3.outcomes)
const apOf = (act) => p3.approvals.find((a) => a[0] && p2.approvals.find((x) => x[0] === a[0])?.[1] === act)?.[1]
check('Stale plan → Needs Refresh; pending approvals (B, C) invalidated; executed A keeps its historical approval', p3.plans[0][1] === 'needs_refresh' && apOf('ACT-2') === false && apOf('ACT-3') === false && apOf('ACT-1') === true, { plans: p3.plans, approvals: p3.approvals })
const blocked = await S((s) => s.workspaces[s.activeId].actions.filter((a) => a.status === 'invalidated').map((a) => a.id))
check('Invalidated actions B and C can no longer execute', blocked.join(',') === 'ACT-2,ACT-3', blocked)
check('Fresh CORE run bound to the new snapshot; baseline low −15,000', p3.run.snapshotHash && p3.run.baselineLow === -1500000, p3.run)
check('Audit chain intact', p3.auditOk, { audit: p3.auditOk })
// Post-settlement B+C must equal +15,000: evaluate via the store's run oracle data (alternatives) or exhaustive table.
const bc = await S((s) => { const ws = s.workspaces[s.activeId]; const r = s.runs[ws.snapshots.at(-1).hash]; const row = (r.oracle?.rows ?? []).find((t) => t.codes.join('') === 'BC'); return row ? row.eval.low : null })
check('Post-settlement B+C minimum = +15,000', bc === 1500000, { bcLow: bc })
// Re-plan on the fresh snapshot: A must be re-drafted for the remaining 5,000 only (no duplicate collection).
await page.goto(BASE + '/missions/protect_cash?nogl=1')
await waitRun()
await page.getByRole('button', { name: /Select CORE plan/ }).click()
await page.waitForTimeout(400)
const p4 = await S((s) => { const ws = s.workspaces[s.activeId]; const plan = ws.plans.at(-1); return { plan: [plan.id, plan.status, plan.snapshotVersion], actions: ws.actions.filter((a) => a.planId === plan.id).map((a) => [a.id, a.code, a.payload.amountMinor]) } })
const newA = p4.actions.find((a) => a[1] === 'A')
check('Re-plan on v2: A re-drafted for remaining EGP 5,000 (no duplicate collection)', p4.plan[1] === 'selected' && newA && newA[2] === 500000, p4)
// T09: approval invalidation when the payload is edited after approval.
await page.goto(BASE + '/ops/actions?nogl=1')
await card(newA[0]).getByRole('button', { name: 'Mark ready' }).click()
await page.waitForTimeout(200)
await card(newA[0]).getByRole('button', { name: 'Approve exact payload' }).click()
await page.waitForTimeout(200)
await card(newA[0]).getByRole('button', { name: new RegExp('^' + newA[0] + ' · ') }).click()
await card(newA[0]).getByLabel('Amount').fill('6000')
await card(newA[0]).getByRole('button', { name: 'Save revision' }).click()
await page.waitForTimeout(300)
const p5 = await page.evaluate((id) => { const s = window.__thirvive.getState(); const ws = s.workspaces[s.activeId]; const a = ws.actions.find((x) => x.id === id); return { status: a.status, amount: a.payload.amountMinor, approvals: ws.approvals.filter((x) => x.actionId === a.id).map((x) => [x.id, x.valid, x.payloadHash === a.payloadHash]) } }, newA[0])
check('T09: editing payload after approval invalidates the approval; action back to draft (cannot execute)', p5.status === 'draft' && p5.amount === 600000 && p5.approvals.length === 1 && p5.approvals[0][1] === false && p5.approvals[0][2] === false, p5)
check('No console errors', logs.length === 0, logs)
if (!steps.every((s) => s.pass)) console.log(await S((s) => s.workspaces[s.activeId].audit.map((e) => e.seq + ' ' + e.type + ' ' + e.detail).join('\n')))
fs.mkdirSync('submission/logs', { recursive: true })
fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), ms: Date.now() - t0, pass: steps.every((s) => s.pass), steps }, null, 2))
await b.close()
process.exit(steps.every((s) => s.pass) ? 0 : 1)
