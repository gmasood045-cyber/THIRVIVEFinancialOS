// Captures live reference / "before" screenshots of external sites into submission/references.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const dir = 'submission/references'
fs.mkdirSync(dir, { recursive: true })
const targets = [
  ['https://thirvive-design-1.vercel.app/', 'design1-before-desktop', 1440, 900],
  ['https://thirvive-design-1.vercel.app/', 'design1-before-mobile', 390, 844],
  ['https://thirvive-design-7.vercel.app/', 'design7-desktop', 1440, 900],
  ['https://thirvive-design-3.vercel.app/', 'design3-desktop', 1440, 900],
  ['https://thirvive-design-5.vercel.app/', 'design5-desktop', 1440, 900],
  ['https://mini-ai-agency-office.vercel.app/', 'mini-ai-agency', 1440, 900],
  ['https://makkook.ai/dios', 'makkook-dios', 1440, 900],
  ['https://agicap.com/', 'agicap', 1440, 900],
  ['https://www.kyriba.com/', 'kyriba', 1440, 900],
]
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const log = []
for (const [url, name, w, h] of targets) {
  const page = await (await b.newContext({ viewport: { width: w, height: h } })).newPage()
  const t = Date.now()
  try {
    const res = await page.goto(url, { waitUntil: 'load', timeout: 45000 })
    await page.waitForTimeout(9000)
    await page.screenshot({ path: `${dir}/${name}.png` })
    log.push({ url, name, status: res?.status() ?? null, title: await page.title(), ms: Date.now() - t, at: new Date().toISOString() })
  } catch (e) {
    log.push({ url, name, status: 'error', error: String(e).slice(0, 200), at: new Date().toISOString() })
  }
  console.log(JSON.stringify(log.at(-1)))
  await page.context().close()
}
fs.writeFileSync(`${dir}/capture_log.json`, JSON.stringify(log, null, 2))
await b.close()
