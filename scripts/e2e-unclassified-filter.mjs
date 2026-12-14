import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const env = readFileSync('.env', 'utf8')
const pick = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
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
await page.getByRole('button', { name: '未分类', exact: true }).click()
await page.waitForTimeout(1500)

const text = await page.locator('body').innerText()
const summary = (text.match(/(\d+)\s*\/\s*(\d+)\s*件/) || []).slice(0, 3)
const chips = await page.locator('span').evaluateAll((nodes) =>
  nodes.map((n) => n.textContent?.trim()).filter((v) => v && ['CARDIGANS', 'TOPS', 'BOTTOMS', 'SETS & DRESSES'].includes(v)),
)

console.log('summary:', summary)
console.log('classified chips still visible:', chips.slice(0, 5))
console.log('errors:', errors.slice(0, 3))
await page.screenshot({ path: 'shots/e2e-unclassified-filter.png' })
await browser.close()
