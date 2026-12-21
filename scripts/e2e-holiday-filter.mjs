import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto('http://localhost:5199/#/admin', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
if (await page.locator('text=Admin access').count()) {
  await page.locator('input[type="email"]').fill(pick('SUPABASE_ADMIN_EMAIL'))
  await page.locator('input[type="password"]').fill(pick('SUPABASE_ADMIN_PASSWORD'))
  await page.locator('button', { hasText: /Sign in/ }).first().click()
  await page.waitForTimeout(3500)
}
await page.goto('http://localhost:5199/#/admin/products', { waitUntil: 'networkidle' })
await page.waitForTimeout(3000)
await page.locator('button[aria-label="Filter by category"]').click()
await page.waitForTimeout(400)
const panel = (await page.locator('body').innerText()).split('\n')
const holidayLine = panel.find((line) => line.includes('节日特选'))
console.log('holiday option:', holidayLine)
await page.getByRole('button', { name: /^节日特选/ }).first().click()
await page.waitForTimeout(1500)
const active = await page.locator('button[aria-label="Filter by category"]').innerText()
console.log('filter label:', active.replace(/\s+/g, ' '))
const text = await page.locator('body').innerText()
console.log('has 198 count:', /\b198\b/.test(text))
console.log('rendered cards:', await page.locator('input[type="checkbox"][aria-label^="Select "]').count())
await page.screenshot({ path: 'shots/e2e-holiday-filter.png' })
console.log('errors:', errors.slice(0, 3))
await browser.close()
