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
await page.locator('button[aria-label^="Edit"]').first().click()
await page.waitForTimeout(2500)
const textOf = async () => {
  const inputs = await page.locator('input').evaluateAll((ns) => ns.map((n) => n.value))
  return inputs.filter((v) => v && v.length > 3 && !v.startsWith('./') && !v.startsWith('http')).slice(0, 3)
}
const before = await textOf()
console.log('before:', before)
console.log('next disabled:', await page.locator('button[aria-label="下一个商品"]').isDisabled())
await page.locator('button[aria-label="下一个商品"]').click()
await page.waitForTimeout(2500)
const after = await textOf()
console.log('after:', after, 'changed:', JSON.stringify(before) !== JSON.stringify(after))
await page.locator('button[aria-label="上一个商品"]').click()
await page.waitForTimeout(2500)
console.log('back:', JSON.stringify(await textOf()) === JSON.stringify(before))
await page.screenshot({ path: 'shots/e2e-editor-arrows.png' })
await browser.close()
