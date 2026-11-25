import { chromium } from 'playwright-core'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await browser.newPage({ viewport: { width: 420, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' })
await page.waitForTimeout(1800)
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

await page.locator('button[aria-label="Open menu"]').click()
await page.waitForTimeout(700)

const drawer = page.locator('div.fixed.inset-x-0.z-50').first()
const box = await drawer.boundingBox()
const bodyOverflow = await page.evaluate(() => document.body.style.overflow)
const hasCurated = await page.locator('text=Curated').count()
const topsClosed = await page.locator('text=Pullover').count()

await page.screenshot({ path: 'scripts/__shot-drawer.png' })
console.log(`drawer=${box ? Math.round(box.width) + 'x' + Math.round(box.height) : 'n/a'} bodyOverflow=${bodyOverflow} curated=${hasCurated} preOpenItems=${topsClosed}`)
console.log('errors:', errors.length ? errors.join(' | ') : 'none')
await browser.close()
