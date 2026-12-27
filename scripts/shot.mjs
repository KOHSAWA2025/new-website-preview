// Local review helper: node scripts/shot.mjs <url> <file.png> [width] [height] [full]
import { chromium } from 'playwright-core'
const [url, file, w = 1440, h = 900, full] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: +w, height: +h } })
p.on('console', (m) => m.type() === 'error' && console.log('console:', m.text().slice(0, 300))); p.on('pageerror', (e) => console.log('pageerror:', e.message))
await p.goto(url, { waitUntil: 'networkidle' }); await p.waitForTimeout(900)
if (full) { const H = await p.evaluate(() => document.documentElement.scrollHeight); for (let y = 0; y < H; y += 700) { await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(90) } await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300) }
await p.screenshot({ path: file, fullPage: !!full }); await b.close()
