import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const env = readFileSync('.env', 'utf8')
const pick = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })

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
await page.waitForTimeout(500)
const labels = await page.locator('button').evaluateAll((nodes) =>
  nodes.map((n) => n.textContent?.trim()).filter(Boolean),
)
const options = labels.filter((t) => /^[A-Z][A-Z &]+$/.test(t) || t === '未分类' || t === '全部分类')
const seen = new Set()
const dups = []
for (const label of options) {
  const key = label.toLowerCase()
  if (seen.has(key)) dups.push(label)
  seen.add(key)
}
console.log('options:', options)
console.log('duplicates:', dups)

await page.getByRole('button', { name: '未分类', exact: true }).click()
await page.waitForTimeout(1500)
const text = await page.locator('body').innerText()
console.log('summary:', (text.match(/(\d+)\s*\/\s*(\d+)\s*件/) || []).slice(0, 3))
await browser.close()
