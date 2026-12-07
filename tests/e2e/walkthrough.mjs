// Records submission/video/thirvive-walkthrough.webm (converted to mp4 afterwards with ffmpeg).
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const BASE = 'http://localhost:3000'
const Q = process.env.Q ?? 'balanced'
fs.mkdirSync('submission/video/raw', { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: 'submission/video/raw', size: { width: 1440, height: 900 } } })
const page = await ctx.newPage()
const S = async (fn) => { for (let i = 0; i < 5; i++) { try { return await page.evaluate(`(${fn})(window.__thirvive.getState())`) } catch { await page.waitForTimeout(700) } } }
const cap = (t) => page.evaluate((t) => {
  let el = document.getElementById('__cap')
  if (!el) { el = document.createElement('div'); el.id = '__cap'; el.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:9999;background:rgba(5,12,28,.88);color:#e8f4ff;border:1px solid rgba(101,221,230,.5);border-radius:10px;padding:8px 14px;font:600 14px Inter,system-ui;pointer-events:none;max-width:900px;text-align:center'; document.body.appendChild(el) }
  el.textContent = t
}, t)
const go = async (p, w = 2500) => { await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')) }, p); await page.waitForTimeout(w) }
const waitRun = async () => { for (let i = 0; i < 120; i++) { if (await S((s) => { const w = s.workspaces[s.activeId]; return !!s.runs[w.snapshots.at(-1).hash] })) return; await page.waitForTimeout(500) } }
await page.goto(`${BASE}/?quality=${Q}`)
await page.evaluate(() => localStorage.clear())
await page.goto(`${BASE}/?quality=${Q}`, { waitUntil: 'load' })
await waitRun()
await page.waitForTimeout(6000)
await cap('THIRVIVE NEXT · Cash World — fixture TV-PYC-91-v1 (headless Chromium, CPU SwiftShader rendering)')
await page.waitForTimeout(5000)
await cap('Safety Path: cash falls to −EGP 35,000 on D40 (week 6); reserve EGP 30,000')
await page.waitForTimeout(4000)
await cap('Select a district: Customers · Receivables')
await page.getByRole('button', { name: /Customers · Receivables/ }).first().click().catch(() => {})
await page.waitForTimeout(6000)
await cap('Transaction tracking: invoice AR-A-49 — origin, destination, status, evidence, risk, interventions')
await go('/world/line/AR-A-49', 7000)
await cap('Financial Time Machine: scrub to D40 — the city and Cash Core follow the model')
const slider = page.getByLabel('Selected day'); await slider.focus()
for (let i = 0; i < 40; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(60) }
await page.waitForTimeout(5000)
await cap('Decision Lab · THIRVIVE CORE: strict target INFEASIBLE → diagnostic best A+B+C, gap EGP 10,000 (not a success)')
await go('/lab', 9000)
await cap('Parallel Worlds: baseline · primary plan · optional financing F (same snapshot, date and camera)')
await go('/lab/worlds', 7000)
await cap('Stress tests: late payments, largest delay, cost +10%, revenue −30%')
await go('/lab/stress', 6000)
await cap('AI Headquarters: six specialists, one shared tool registry')
await go('/hq', 8000)
await cap('Mathematical AI Board: real deterministic tool calls; the solver is authoritative, votes are advisory')
await page.getByRole('button', { name: /Convene/ }).click()
for (let i = 0; i < 40; i++) { if (!(await S((s) => s.board.running))) break; await page.waitForTimeout(700) }
await page.waitForTimeout(3000)
await cap('Mission Protect Your Cash → select the CORE plan (diagnostic, target unmet)')
await go('/missions/protect_cash', 3000)
await page.getByRole('button', { name: /Select CORE plan/ }).click()
await page.waitForTimeout(3000)
await cap('Action Depot: exact payloads with hashes → ready → approve → execute A (prototype channel)')
await go('/ops/actions', 2500)
for (const l of ['Mark ready', 'Approve exact payload']) for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: l }).first().click(); await page.waitForTimeout(500) }
const card = (id) => page.locator('div.rounded-xl', { has: page.getByText(new RegExp('^' + id + ' · ')) })
await card('ACT-1').getByRole('button', { name: 'Execute (prototype channel)' }).click()
await page.waitForTimeout(3000)
await cap('Independent evidence: synthetic bank receipt EGP 20,000 on D40 for AR-A-49 (executed ≠ achieved)')
await go('/ops/outcomes', 2500)
await page.getByRole('button', { name: 'Post receipt' }).click()
await page.waitForTimeout(2500)
await cap('Duplicate bank callback ignored · EGP 5,000 remains · stale plan → Needs Refresh · B/C approvals invalidated')
await page.getByRole('button', { name: 'Replay same callback' }).click()
await page.waitForTimeout(6000)
await cap('Re-optimized on the new snapshot: the world reflects the settled receipt')
await go('/', 9000)
await cap('Arabic · RTL')
await page.getByRole('button', { name: /العربية/ }).first().click().catch(() => {})
await page.waitForTimeout(7000)
await ctx.close()
const v = await page.video().path()
fs.copyFileSync(v, 'submission/video/thirvive-walkthrough.webm')
await b.close()
console.log('video', v)
