import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] })
const page = await context.newPage()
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
await page.evaluate(() => {
  window.__copyDiag = []
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'c' && (e.ctrlKey || e.metaKey)) {
      window.__copyDiag.push({ phase: 'keydown' })
      setTimeout(() => window.__copyDiag.push({ phase: 'keydown-after', prevented: e.defaultPrevented }), 0)
    }
  })
  window.addEventListener('copy', (e) => {
    window.__copyDiag.push({ phase: 'copy', prevented: e.defaultPrevented })
  })
})
const values = await page.locator('input').evaluateAll((ns) => ns.map((n) => n.value))
const nameIndex = values.findIndex((v) => v.startsWith('Satin Kitten'))
const target = page.locator('input').nth(nameIndex)
await target.click()
await target.press('Control+A')
await target.press('Control+C')
await page.waitForTimeout(500)
const clip = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e.message))
console.log('input copy clipboard:', JSON.stringify(clip))

const title = page.locator('h2', { hasText: '编辑商品' }).first()
await title.click({ clickCount: 3 })
await page.keyboard.press('Control+C')
await page.waitForTimeout(500)
const clip2 = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e.message))
console.log('label copy clipboard:', JSON.stringify(clip2), 'selection:', await page.evaluate(() => String(window.getSelection() || '')))
console.log('diag:', await page.evaluate(() => window.__copyDiag))
console.log('errors:', errors.slice(0, 3))
await browser.close()
