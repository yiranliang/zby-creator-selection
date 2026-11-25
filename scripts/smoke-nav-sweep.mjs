import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = process.env.BASE_URL || 'http://localhost:5173'
const env = readFileSync('.env', 'utf8')
const pick = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(`[front] ${e.message}`))

const check = async (label, url, wait = 2000) => {
  await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(wait)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  const crash = await page.getByText('This page could not be displayed').count()
  const cards = await page.locator('article').count()
  console.log(`${label}: crash=${crash} cards=${cards}`)
  if (crash) errors.push(`${label}: crash card visible`)
}

await check('front all', '/')
await check('front brand', '/?brand=ccb')

/* 点 SALE */
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
await page.keyboard.press('Escape')
await page.getByRole('button', { name: /^SALE$/ }).first().click().catch(() => {})
await page.waitForTimeout(2000)
console.log('after SALE:', await page.locator('article').count())

/* 点 TOPS 分组 */
await page.getByRole('button', { name: /^TOPS/ }).first().click().catch(() => {})
await page.waitForTimeout(1800)
console.log('after TOPS:', await page.locator('article').count())

/* 后台商品库 */
const email = page.locator('input[type="email"]').first()
await page.goto(`${BASE}/#/admin/brands/sdms/products`, { waitUntil: 'networkidle' })
await page.waitForTimeout(2500)
if (await email.count()) {
  await email.fill(pick('SUPABASE_ADMIN_EMAIL'))
  await page.locator('input[type="password"]').first().fill(pick('SUPABASE_ADMIN_PASSWORD'))
  await page.getByRole('button', { name: /sign in/i }).first().click()
  await page.waitForTimeout(4000)
  await page.goto(`${BASE}/#/admin/brands/sdms/products`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(3000)
}
const adminCrash = await page.getByText('This page could not be displayed').count()
console.log(`admin products: crash=${adminCrash}`)
if (adminCrash) errors.push('[admin] crash card visible')

console.log('errors:', errors.length ? errors.join(' | ') : 'none')
await browser.close()
process.exit(errors.length ? 1 : 0)
