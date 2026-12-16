import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const db = createClient(pick('VITE_SUPABASE_URL'), pick('VITE_SUPABASE_ANON_KEY'))
await db.auth.signInWithPassword({ email: pick('SUPABASE_ADMIN_EMAIL'), password: pick('SUPABASE_ADMIN_PASSWORD') })
const hiddenOf = async () => {
  const { data } = await db.from('products').select('hidden').eq('sku', 'C8P484').maybeSingle()
  return data?.hidden
}

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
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
await page.locator('input[placeholder*="搜索货号"]').first().fill('C8P484')
await page.waitForTimeout(2000)

console.log('hidden before:', await hiddenOf())
const checkbox = page.locator('input[type="checkbox"][aria-label^="Select "]').first()
await checkbox.check()
await page.waitForTimeout(300)
await page.locator('button').filter({ hasText: /^状态\s*▾$/ }).first().click()
await page.waitForTimeout(300)
await page.getByRole('button', { name: '隐藏', exact: true }).first().click()
await page.waitForTimeout(1500)
console.log('hidden after hide:', await hiddenOf())
console.log('undo visible:', await page.locator('button', { hasText: /^撤销$/ }).count())
await page.screenshot({ path: 'shots/e2e-undo-toast.png' })
await page.locator('button', { hasText: /^撤销$/ }).first().click()
await page.waitForTimeout(2000)
console.log('hidden after undo:', await hiddenOf())
console.log('errors:', errors.slice(0, 3))
await browser.close()
