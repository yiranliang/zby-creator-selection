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
await page.locator('input[type="checkbox"][aria-label^="Select "]').first().check()
await page.waitForTimeout(300)
await page.locator('button', { hasText: /^标记/ }).first().click()
await page.waitForTimeout(300)
await page.getByRole('button', { name: '标签', exact: true }).click()
await page.waitForTimeout(600)

const templates = page.locator('button[aria-label^="Batch badge template"]')
const count = await templates.count()
const labels = []
for (let i = 0; i < count; i += 1) {
  const btn = templates.nth(i)
  labels.push({ label: await btn.getAttribute('aria-label'), bg: await btn.evaluate((el) => getComputedStyle(el).backgroundColor) })
}
console.log('templates:', labels)
const newBtn = page.locator('button[aria-label^="Batch badge template New "]')
await newBtn.click()
await page.waitForTimeout(300)
console.log('text input:', await page.locator('input[aria-label="Batch badge tags, comma separated"]').inputValue())
console.log('New pressed:', await newBtn.getAttribute('aria-pressed'))
console.log('custom color input:', await page.locator('input[aria-label="Batch badge custom color"]').inputValue())
await page.screenshot({ path: 'shots/e2e-batch-badge-templates.png' })
console.log('errors:', errors.slice(0, 3))
await browser.close()
