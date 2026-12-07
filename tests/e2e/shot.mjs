// Usage: node tests/e2e/shot.mjs <url-path> <out.png> [width] [height] [waitMs] [js-to-eval-after-load]
import { chromium } from 'playwright-core'
const [, , path = '/', out = '/tmp/shot.png', w = '1440', h = '900', wait = '12000', js = ''] = process.argv
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await (await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 })).newPage()
const logs = []
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && logs.push(`${m.type()}: ${m.text().slice(0, 300)}`))
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e).slice(0, 400)}`))
const t0 = Date.now()
await page.goto('http://localhost:3000' + path, { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(+wait)
if (js) { await page.evaluate(js); await page.waitForTimeout(4000) }
await page.screenshot({ path: out })
const info = await page.evaluate(() => ({ renderer: window.__thrRenderer, title: document.title }))
console.log(JSON.stringify({ ms: Date.now() - t0, info, logs: logs.slice(0, 15) }, null, 1))
await browser.close()
