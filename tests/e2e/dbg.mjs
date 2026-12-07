import { chromium } from 'playwright-core'
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
await p.goto('http://localhost:3000/', { waitUntil: 'load' }); await p.waitForTimeout(18000)
console.log(await p.evaluate(() => [...document.querySelectorAll('.tw-card')].map(e => { const w=e.parentElement; const r=e.getBoundingClientRect(); return `${e.querySelector('.tw-card-name')?.textContent} tr=${w.style.translate} vis=${w.style.visibility} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} pe=${w.style.pointerEvents}` }).join('\n')))
await b.close()
