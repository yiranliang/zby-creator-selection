import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } })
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
await page.locator('input[placeholder*="搜索货号"]').first().fill('H2F632')
await page.waitForTimeout(2000)
await page.locator('button[aria-label^="Edit"]').first().click()
await page.waitForTimeout(3000)
const trigger = page.locator('button[aria-label="分类"]').first()
console.log('trigger count:', await trigger.count())
if (!(await trigger.count())) {
  console.log('buttons:', await page.locator('button').evaluateAll((ns) => ns.map((n) => n.getAttribute('aria-label') || n.textContent?.trim()).filter(Boolean).slice(0, 30)))
} else {
  await trigger.click()
  await page.waitForTimeout(500)
  const body = await page.locator('body').innerText()
  const has = (name) => body.includes(name)
  console.log('wr-only:', {
    MAXI: has('MAXI DRESS'),
    MINI: has('MINI DRESS'),
    MIDI: has('MIDI DRESS'),
    BOOTS: has('BOOTS'),
    HEELS: has('HEELS'),
    TOPS: has('TOPS'),
  })
}
await page.screenshot({ path: 'shots/e2e-editor-brand-groups.png' })
await browser.close()
