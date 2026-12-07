// Route sweep + screenshots + timings. Usage: node tests/e2e/tour.mjs [desktop|mobile|ar]
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const mode = process.argv[2] ?? 'desktop'
const BASE = 'http://localhost:3000'
const vp = mode === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 }
const dir = `submission/screenshots/final/${mode}`
fs.mkdirSync(dir, { recursive: true })
fs.mkdirSync('submission/logs', { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 1, ...(process.env.VIDEO ? { recordVideo: { dir: 'submission/video/raw', size: vp } } : {}) })
const page = await ctx.newPage()
const errors = []
let route = '(load)'
page.on('console', (m) => m.type() === 'error' && errors.push({ route, text: m.text().slice(0, 300) }))
page.on('pageerror', (e) => errors.push({ route, text: 'pageerror ' + String(e).slice(0, 300) }))
const S = async (fn) => { for (let i = 0; i < 5; i++) { try { return await page.evaluate(`(${fn})(window.__thirvive.getState())`) } catch (e) { await page.waitForTimeout(800) } } throw new Error('state unavailable') }
const go = async (path, wait = 1200) => {
  route = path
  await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')) }, path)
  await page.waitForTimeout(wait)
}
const waitRun = async () => {
  for (let i = 0; i < 160; i++) {
    if (await S((s) => { const ws = s.workspaces[s.activeId]; return !!s.runs[ws.snapshots.at(-1).hash] })) return
    await page.waitForTimeout(500)
  }
}
const shot = (name) => page.screenshot({ path: `${dir}/${name}.png` })
const result = { mode, viewport: vp, routes: [], datasets: [], perf: {} }
const t0 = Date.now()
await page.goto(BASE + '/' + (mode === 'ar' ? '?lang=ar' : ''))
await page.evaluate(() => localStorage.clear())
await page.goto(BASE + '/' + (mode === 'ar' ? '?lang=ar' : ''), { waitUntil: 'load' })
result.perf.loadEventMs = Date.now() - t0
await waitRun()
result.perf.firstCoreRunMs = Date.now() - t0
result.perf.solver = await S((s) => s.solver.log)
await page.waitForTimeout(9000)
result.perf.fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => { n++; performance.now() - t < 5000 ? requestAnimationFrame(f) : r(+(n / ((performance.now() - t) / 1000)).toFixed(1)) }; requestAnimationFrame(f) }))
result.perf.memoryMB = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null))
await shot('01-cash-world')
const lineId = await S((s) => { const ws = s.workspaces[s.activeId]; return ws.snapshots.at(-1).state.events.find((e) => e.id.startsWith('AR'))?.id ?? ws.snapshots.at(-1).state.events[0].id })
const routes = [
  ['/world/district/customers', '02-district-customers'], ['/world/core', '03-cash-core'], [`/world/line/${encodeURIComponent(lineId)}`, '04-transaction-tracking'],
  ['/cash/now', '05-cash-now'], ['/cash/ahead', '06-cash-ahead'], ['/cash/outlook', '07-strategic-outlook'], ['/why', '08-why'], ['/evidence', null], ['/data-health', '09-data-health'], ['/events', null], ['/changes', null],
  ['/lab', '10-lab-optimize'], ['/lab/worlds', '11-lab-parallel-worlds'], ['/lab/strategy', null], ['/lab/funding', '12-lab-funding'], ['/lab/simulate', '13-lab-simulate'], ['/lab/compare', null], ['/lab/stress', '14-lab-stress'], ['/lab/chain', '15-lab-chain-reaction'], ['/lab/plan', null],
  ['/hq', '16-hq'], ['/hq/ask', null], ['/hq/squad', '18-hq-squad'], ['/hq/mcp', '19-hq-mcp'], ['/hq/agent/detective', null],
  ['/missions', '20-missions'], ['/missions/afford_hire', null],
  ['/ops/actions', null], ['/ops/outcomes', '21-ops-outcomes'], ['/ops/register', null], ['/ops/learning', null], ['/ops/outbox', null], ['/ops/audit', '22-ops-audit'],
  ['/workspace/profile', '23-workspace-profile'], ['/workspace/data', '24-workspace-data'], ['/workspace/import', null], ['/workspace/connections', null], ['/workspace/privacy', null], ['/workspace/model', null], ['/workspace/settings', null], ['/workspace/new', null], ['/does-not-exist', null],
]
for (const [p, name] of routes) {
  const before = errors.length
  const isStage = /^\/(lab|hq)(\/|$)/.test(p) && p !== route
  await go(p, isStage ? 5000 : 1300)
  if (name) await shot(name)
  result.routes.push({ path: p, errors: errors.length - before, title: await page.title() })
}
// AI Board session: real sequential tool calls.
await go('/hq', 4000)
const tb = Date.now()
await page.getByRole('button', { name: /Convene|انعقاد/ }).click()
await page.waitForTimeout(4500)
await shot('17-hq-board-in-session')
for (let i = 0; i < 60; i++) { if (!(await S((s) => s.board.running))) break; await page.waitForTimeout(500) }
result.board = await S((s) => ({ steps: s.board.steps.map((x) => ({ agent: x.agent, kind: x.kind, tool: x.tool?.tool ?? null, ok: x.tool?.ok ?? null, ms: x.tool ? +x.tool.ms.toFixed(2) : null })), agents: Object.fromEntries(Object.entries(s.agents).map(([k, v]) => [k, v.state])) }))
result.board.wallMs = Date.now() - tb
await page.waitForTimeout(1500)
await shot('17b-hq-board-complete')
// Ask: deterministic, cited.
await go('/hq/ask', 1500)
await page.getByRole('button', { name: 'Why is cash tight?' }).click().catch(() => {})
await page.waitForTimeout(600)
await shot('18b-hq-ask')
// Datasets: each workspace inferred objective + result.
if (mode === 'desktop') {
  for (const ws of ['ws-clinic', 'ws-nile', 'ws-pyramid', 'ws-alex', 'ws-redsea', 'ws-delta']) {
    route = `?ws=${ws}`
    const t = Date.now()
    await page.goto(`${BASE}/?ws=${ws}`, { waitUntil: 'load' })
    await waitRun()
    const r = await S((s) => { const ws = s.workspaces[s.activeId]; const r = s.runs[ws.snapshots.at(-1).hash]; return { ws: ws.name, objective: r.objective.title, mission: r.objective.mission, label: r.primary.label, codes: r.primary.codes, low: r.primary.metrics.low, strict: r.strict.status, engine: r.engine.name, oracle: r.oracleAgrees, totalMs: Math.round(r.timings.totalMs) } })
    result.datasets.push({ ...r, wallMs: Date.now() - t })
    if (ws !== 'ws-delta') { await page.waitForTimeout(7000); await shot(`30-dataset-${ws}`) }
  }
}
result.errors = errors
result.totalMs = Date.now() - t0
fs.writeFileSync(`submission/logs/tour-${mode}.json`, JSON.stringify(result, null, 2))
console.log(JSON.stringify({ mode, routes: result.routes.length, errors: errors.length, perf: { ...result.perf, solver: undefined }, board: result.board?.steps.length, datasets: result.datasets.map((d) => `${d.ws}: ${d.mission} ${d.codes.join('+')} ${d.label}`) }, null, 1))
await ctx.close()
await b.close()
