import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = process.env.BASE_URL || 'http://localhost:5173'

const env = readFileSync('.env', 'utf8')
const pick = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const EMAIL = pick('SUPABASE_ADMIN_EMAIL')
const PASSWORD = pick('SUPABASE_ADMIN_PASSWORD')

const errors = []
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })

page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => {
  const text = m.text()
  if (m.type() === 'error' && !/favicon|Failed to load resource|Supabase|JWT|fetch|Auth/i.test(text)) {
    errors.push(`console: ${text}`)
  }
})

await page.goto(`${BASE}/#/admin`, { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)

/* 登录（若已在登录页） */
const emailInput = page.locator('input[type="email"]').first()
if (await emailInput.count()) {
  await emailInput.fill(EMAIL)
  await page.locator('input[type="password"]').first().fill(PASSWORD)
  await page.getByRole('button', { name: /sign in/i }).first().click()
  await page.waitForTimeout(4000)
}

/* 进入品牌商品库 */
await page.goto(`${BASE}/#/admin/brands/sdms/products`, { waitUntil: 'networkidle' })
await page.waitForTimeout(4000)

const crashed = await page.getByText('This page could not be displayed').count()
const cards = await page.locator('article').count()
console.log(`crashCard=${crashed} productCards=${cards}`)
console.log('errors:', errors.length ? errors.join(' | ') : 'none')

await browser.close()
process.exit(errors.length || crashed ? 1 : 0)
