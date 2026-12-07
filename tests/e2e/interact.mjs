// Interaction evidence: 3D mesh picking, wheel zoom, keyboard navigation, time-driven model, KPI reconciliation,
// transaction deep link, CSV import through the UI. Writes submission/logs/e2e-interact.json.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import crypto from 'node:crypto'
const BASE = 'http://localhost:3000'
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
page.on('pageerror', (e) => errors.push('pageerror ' + String(e).slice(0, 300)))
const S = async (fn) => { for (let i = 0; i < 5; i++) { try { return await page.evaluate(`(${fn})(window.__thirvive.getState())`) } catch { await page.waitForTimeout(700) } } }
const steps = []
const check = (name, pass, detail) => { steps.push({ name, pass: !!pass, detail }); console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(detail).slice(0, 300)) }
const hash = async () => crypto.createHash('sha1').update(await page.locator('canvas').first().screenshot()).digest('hex').slice(0, 12)
await page.goto(BASE + '/')
await page.evaluate(() => localStorage.clear())
await page.goto(BASE + '/', { waitUntil: 'load' })
for (let i = 0; i < 120 && !(await S((s) => { const w = s.workspaces[s.activeId]; return !!s.runs[w.snapshots.at(-1).hash] })); i++) await page.waitForTimeout(500)
await page.waitForTimeout(9000)
// 1. Mesh picking: click points across the free stage until a 3D object is selected via raycast.
let picked = null
for (const [x, y] of [[640, 420], [640, 360], [600, 470], [700, 450], [520, 520], [760, 540], [450, 430]]) {
  await page.mouse.click(x, y)
  await page.waitForTimeout(1500)
  picked = await S((s) => s.ui.selected)
  if (picked) { check('3D mesh picking selects a model object via raycast click', true, { at: [x, y], picked, url: page.url() }); break }
}
if (!picked) check('3D mesh picking selects a model object via raycast click', false, 'no selection')
await page.getByRole('button', { name: 'Close' }).first().click().catch(() => {})
await page.goto(BASE + '/', { waitUntil: 'load' }); await page.waitForTimeout(9000)
// 2. Wheel zoom changes the rendered view.
const h0 = await hash()
await page.mouse.move(640, 430); await page.mouse.wheel(0, -900); await page.waitForTimeout(3500)
const h1 = await hash()
check('Mouse-wheel zoom changes the camera view (canvas pixels differ)', h0 !== h1, { before: h0, after: h1 })
// 3. Time drives the model: keyboard on the day slider moves the selected day and the Cash Core balance.
const slider = page.getByLabel('Selected day')
await slider.focus()
const d0 = await S((s) => s.ui.day)
for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight')
await page.waitForTimeout(2500)
const d1 = await S((s) => s.ui.day)
const tracker = await page.locator('text=/D40|12 Feb|Feb 12/').count()
check('Keyboard scrub on the Time Machine moves the model day (0 → 40)', d0 === 0 && d1 === 40, { d0, d1, tracker })
const h2 = await hash()
check('3D world re-renders for the new day (Cash Core column/packets change)', h2 !== h1, { h1, h2 })
// 4. KPI reconciliation: headline values come from the same model as the analyst and inspector.
const kpi = await page.locator('main').evaluate(() => document.body.innerText)
check('KPI strip, analyst and plan card reconcile to the model (−35,000 low on D40; ABC 20,000; gap 10,000)', /−EGP 35,000/.test(kpi) && /D40/.test(kpi) && /EGP 20K|EGP 20,000/.test(kpi) && /EGP 10K|EGP 10,000/.test(kpi), { found: ['−EGP 35,000', 'D40', '20K', '10K'].map((t) => kpi.includes(t)) })
// 5. Keyboard navigation: Tab to the Decision Lab nav link and activate it.
await page.keyboard.press('Escape')
await page.locator('a[href="/lab"]').first().focus()
await page.keyboard.press('Enter')
await page.waitForTimeout(3000)
check('Keyboard activation of rail navigation reaches /lab', page.url().endsWith('/lab'), { url: page.url() })
// 6. Transaction tracking deep link by invoice reference.
await page.goto(BASE + '/world/line/AR-A-49', { waitUntil: 'load' })
await page.waitForTimeout(10000)
const inspector = await page.locator('aside[aria-label="Inspector"]').innerText()
check('Direct URL /world/line/AR-A-49 opens the transaction inspector after refresh', /AR-A-49/.test(inspector) && !/not on the current path/.test(inspector), { text: inspector.slice(0, 400) })
await page.screenshot({ path: 'submission/screenshots/final/desktop/04-transaction-tracking.png' })
// 7. CSV import through the UI: the supplied events CSV re-imported must merge, never duplicate.
await page.goto(BASE + '/workspace/import', { waitUntil: 'load' })
await page.waitForTimeout(2500)
await page.setInputFiles('input[type=file]', 'reference/Financial_Tests/protect_your_cash_events.csv')
await page.waitForTimeout(1500)
const prev = await page.locator('main').innerText()
const m = prev.match(/(\d+) new · (\d+) merged · (\d+) review · (\d+) held/)
check('UI CSV import of the supplied events file: identity resolution merges, adds nothing twice', m && Number(m[1]) === 0 && Number(m[2]) > 0, { summary: m?.[0] })
await page.screenshot({ path: 'submission/screenshots/final/desktop/25-workspace-import-preview.png' })
// 8. Spec mission script: simulate A+B (T02) in Lab → Compare with the combination simulator.
await page.goto(BASE + '/lab/compare', { waitUntil: 'load' })
for (let i = 0; i < 120 && !(await S((s) => { const w = s.workspaces[s.activeId]; return !!s.runs[w.snapshots.at(-1).hash] })); i++) await page.waitForTimeout(500)
await page.waitForTimeout(3000)
await page.getByRole('button', { name: /^A$/ }).click()
await page.getByRole('button', { name: /^B$/ }).click()
await page.waitForTimeout(800)
const sim = await page.locator('aside[aria-label="Inspector"]').innerText()
check('T02 via UI: simulate A+B → min 8,000, gap 22,000, cost 1,100; original unchanged', /EGP 8K/.test(sim) && /EGP 22K/.test(sim) && /EGP 1\.1K/.test(sim) && /not modified/.test(sim), { excerpt: sim.slice(sim.indexOf('Simulate a combination'), sim.indexOf('Simulate a combination') + 260) })
await page.screenshot({ path: 'submission/screenshots/final/desktop/26-lab-compare-simulate-AB.png' })
// 9. Disable A (counterparty declined) → re-optimization → best diagnostic B+C at −5,000 (T04), no invented collection.
await page.goto(BASE + '/lab/strategy', { waitUntil: 'load' })
await page.waitForTimeout(3500)
await page.getByRole('button', { name: 'Mark unavailable (counterparty declined)' }).first().click()
let t04 = null
for (let i = 0; i < 80; i++) {
  t04 = await S((s) => { const w = s.workspaces[s.activeId]; const r = s.runs[w.snapshots.at(-1).hash]; return r ? { codes: r.primary.codes, low: r.primary.metrics.low, label: r.primary.label, version: w.snapshots.at(-1).version } : null })
  if (t04) break
  await page.waitForTimeout(500)
}
check('T04 via UI: A unavailable → re-optimized diagnostic B+C, low −5,000 (no invented collection)', t04 && t04.codes.join('') === 'BC' && t04.low === -500000 && t04.version === 2, t04)
check('No console errors', errors.length === 0, errors)
fs.mkdirSync('submission/logs', { recursive: true })
fs.writeFileSync('submission/logs/e2e-interact.json', JSON.stringify({ at: new Date().toISOString(), pass: steps.every((s) => s.pass), steps }, null, 2))
await b.close()
process.exit(steps.every((s) => s.pass) ? 0 : 1)
