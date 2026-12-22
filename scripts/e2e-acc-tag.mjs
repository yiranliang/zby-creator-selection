import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

/* storefront: ACC card badge */
await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(4000)
const skip = page.locator('button', { hasText: /^Skip$/ }).first()
if (await skip.count()) await skip.click()
const search = page.locator('input[type="search"], input[placeholder*="Search"], input[aria-label*="Search"]').first()
await search.fill('RC6023')
await page.waitForTimeout(2200)
const body = await page.locator('body').innerText()
console.log('storefront ACC badge visible:', /(^|\n)ACC(\n|$)/.test(body))
await page.screenshot({ path: 'shots/e2e-acc-card.png' })

/* admin: ACC tag filter */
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
const tagBtn = page.locator('button', { hasText: /^标签/ }).first()
await tagBtn.click()
await page.waitForTimeout(300)
const menu = await page.locator('body').innerText()
console.log('ACC option present:', /ACC\s*10/.test(menu))
await page.getByRole('button', { name: /^ACC/ }).last().click()
await page.waitForTimeout(1200)
console.log('filter label:', (await tagBtn.innerText()).replace(/\s+/g, ' '))
await page.screenshot({ path: 'shots/e2e-acc-filter.png' })
console.log('errors:', errors.slice(0, 3))
await browser.close()
