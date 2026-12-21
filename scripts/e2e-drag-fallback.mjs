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
await page.locator('input[placeholder*="搜索货号"]').first().fill('M5D344')
await page.waitForTimeout(2000)
await page.locator('button[aria-label^="Edit"]').first().click()
await page.waitForTimeout(2500)

const getMain = async () => {
  const vals = await page.locator('input').evaluateAll((ns) => ns.map((n) => n.value))
  return vals.find((v) => v.startsWith('http') || v.includes('placeholder')) || ''
}
const cards = page.locator('[data-drag-colour]')
const before = await getMain()
let url = ''
for (let i = 0; i < (await cards.count()); i += 1) {
  const vals = await cards.nth(i).locator('input').evaluateAll((ns) => ns.map((n) => n.value))
  const u = vals.find((v) => v.startsWith('http'))
  if (u && u !== before) { url = u; break }
}
console.log('picked different url:', Boolean(url))
const targetUrl = url
await page.evaluate((u) => {
  const target = document.querySelector('[data-main-image-drop]')
  const dt = new DataTransfer()
  dt.setData('text/plain', u)
  target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
  target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
}, targetUrl)
await page.waitForTimeout(800)
const after = await getMain()
console.log('native text/plain fallback applied:', before !== after && after.startsWith(targetUrl.slice(0, 50)))
console.log('main after:', after.slice(0, 60))
await browser.close()
