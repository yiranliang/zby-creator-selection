import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const db = createClient(pick('VITE_SUPABASE_URL'), pick('VITE_SUPABASE_ANON_KEY'))
await db.auth.signInWithPassword({ email: pick('SUPABASE_ADMIN_EMAIL'), password: pick('SUPABASE_ADMIN_PASSWORD') })
const { data: ctgRows } = await db.from('products').select('id,brand_sort').eq('brand_id', 'ctg')
writeFileSync('backups/pre-brand-bottom-test.json', JSON.stringify(ctgRows), 'utf8')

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
await page.goto('http://localhost:5199/#/admin/brands/ctg/products', { waitUntil: 'networkidle' })
await page.waitForTimeout(3000)
await page.locator('input[placeholder*="搜索货号"]').first().fill('H4D289')
await page.waitForTimeout(2000)
await page.locator('input[type="checkbox"][aria-label^="Select "]').first().check()
await page.waitForTimeout(300)
await page.locator('button', { hasText: /^状态\s*▾$/ }).first().click()
await page.waitForTimeout(300)
await page.getByRole('button', { name: '置底', exact: true }).click()
await page.waitForTimeout(3500)

const after = await db.from('products').select('brand_sort').eq('sku', 'H4D289').maybeSingle()
const ctgMax = await db.from('products').select('brand_sort').eq('brand_id', 'ctg').order('brand_sort', { ascending: false }).limit(1)
console.log('after 置底 brand_sort:', after.data?.brand_sort, 'brand max:', ctgMax.data?.[0]?.brand_sort)
const body = await page.locator('body').innerText()
console.log('toast shown:', body.includes('已在品牌内置底'))
await page.locator('button', { hasText: /^撤销$/ }).first().click()
let restored = null
let restoredMax = null
for (let i = 0; i < 30; i += 1) {
  await page.waitForTimeout(500)
  restored = await db.from('products').select('brand_sort').eq('sku', 'H4D289').maybeSingle()
  restoredMax = await db.from('products').select('brand_sort').eq('brand_id', 'ctg').order('brand_sort', { ascending: false }).limit(1)
  if (restored.data?.brand_sort === 0 && restoredMax.data?.[0]?.brand_sort === 0) break
}
console.log('after undo brand_sort:', restored.data?.brand_sort, 'brand max:', restoredMax.data?.[0]?.brand_sort)
console.log('errors:', errors.slice(0, 3))
await browser.close()
