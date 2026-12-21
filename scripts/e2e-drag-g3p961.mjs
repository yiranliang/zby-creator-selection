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
await page.locator('input[placeholder*="搜索货号"]').first().fill('G3P961')
await page.waitForTimeout(2000)
await page.locator('button[aria-label^="Edit"]').first().click()
await page.waitForTimeout(4000)

const mainInput = async () => {
  const vals = await page.locator('input').evaluateAll((ns) => ns.map((n) => n.value))
  return vals.find((v) => v.startsWith('http') || v.includes('placeholder')) || '(none)'
}
const cards = page.locator('[data-drag-colour]')
const urls = []
for (let i = 0; i < (await cards.count()); i += 1) {
  const vals = await cards.nth(i).locator('input').evaluateAll((ns) => ns.map((n) => n.value))
  urls.push(vals.find((v) => v.startsWith('http')) || '')
}
console.log('cards:', await cards.count(), 'urls:', urls.map((u) => u.slice(0, 45)))
console.log('main:', (await mainInput()).slice(0, 80))

let target = -1
for (let i = 0; i < urls.length; i += 1) {
  if (urls[i] && urls[i] !== (await mainInput())) { target = i; break }
}
if (target >= 0) {
  await cards.nth(target).dragTo(page.locator('[data-main-image-drop]'))
  await page.waitForTimeout(1000)
  console.log('after drag main:', (await mainInput()).slice(0, 80))
  console.log('driver url:', urls[target].slice(0, 80))
  const body = (await page.textContent('body'))?.replace(/\s+/g, ' ')
  console.log('toast:', body?.match(/[^ ]*主图[^ ]*/g)?.slice(-2))
}
console.log('errors:', errors.slice(0, 3))
await browser.close()
