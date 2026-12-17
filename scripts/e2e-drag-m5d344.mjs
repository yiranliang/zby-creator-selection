import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } })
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
await page.locator('input[placeholder*="搜索货号"]').first().fill('M5D344')
await page.waitForTimeout(2000)
await page.locator('button[aria-label^="Edit"]').first().click()
await page.waitForTimeout(2500)

const cards = page.locator('[data-drag-colour]')
const count = await cards.count()
for (let i = 0; i < count; i += 1) {
  const card = cards.nth(i)
  const colour = await card.getAttribute('data-drag-colour')
  const urlValue = await card.locator('input[type="url"], input[type="text"]').last().inputValue().catch(() => '?')
  const hasImg = await card.locator('img').count()
  console.log(i, JSON.stringify(colour), 'img:', hasImg, 'url:', urlValue.slice(0, 60))
}
const mainInput = page.locator('[data-main-image-drop]').locator('..').locator('input').first()
const before = await page.locator('main').count()
const firstWithImg = cards.filter({ has: page.locator('img') }).first()
if (await firstWithImg.count()) {
  const main = page.locator('[data-main-image-drop]')
  await firstWithImg.dragTo(main)
  await page.waitForTimeout(1000)
  const body = (await page.textContent('body'))?.replace(/\s+/g, ' ')
  console.log('toast after drag:', body?.match(/主图[^ ]*/g)?.slice(0, 2))
}
console.log('errors:', errors.slice(0, 3))
await page.screenshot({ path: 'shots/e2e-M5D344-drag.png' })
await browser.close()
