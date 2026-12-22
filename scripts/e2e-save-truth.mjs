import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const db = createClient(pick('VITE_SUPABASE_URL'), pick('VITE_SUPABASE_ANON_KEY'))
await db.auth.signInWithPassword({ email: pick('SUPABASE_ADMIN_EMAIL'), password: pick('SUPABASE_ADMIN_PASSWORD') })
const { data: original } = await db.from('products').select('id,sku,name,updated_at').eq('sku', 'M5D344').maybeSingle()
console.log('original:', original.name, original.updated_at)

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

/* 0-row UPDATE must not report success */
const zeroRow = await page.evaluate(async () => {
  const store = await import('/src/store/productStore.js')
  try {
    await store.updateProduct('pZZZZZZ', { name: 'No such product' })
    return 'no error (BAD)'
  } catch (e) {
    return e.message
  }
})
console.log('zero-row update error:', zeroRow)

/* normal save persists */
await page.locator('input[placeholder*="搜索货号"]').first().fill('M5D344')
await page.waitForTimeout(1800)
await page.locator('button[aria-label^="Edit"]').first().click()
await page.waitForTimeout(2500)
const inputs = page.locator('input')
let nameInput = null
for (let i = 0; i < (await inputs.count()); i += 1) {
  if ((await inputs.nth(i).inputValue()).startsWith(original.name.slice(0, 20))) { nameInput = inputs.nth(i); break }
}
await nameInput.fill(`${original.name} [SAVE-TEST]`)
await page.getByRole('button', { name: '保存修改', exact: true }).click()
await page.waitForTimeout(2500)
const afterSave = await db.from('products').select('name,updated_at').eq('id', original.id).maybeSingle()
console.log('saved persists:', afterSave.data?.name === `${original.name} [SAVE-TEST]`, 'updated_at changed:', afterSave.data?.updated_at !== original.updated_at)

/* conflict: open editor, external save, then try to save stale draft */
await page.locator('input[placeholder*="搜索货号"]').first().fill('M5D344')
await page.waitForTimeout(1500)
await page.locator('button[aria-label^="Edit"]').first().click()
await page.waitForTimeout(2500)
await db.from('products').update({ name: `${original.name} [EXTERNAL]` }).eq('id', original.id)
const inputs2 = page.locator('input')
let nameInput2 = null
for (let i = 0; i < (await inputs2.count()); i += 1) {
  const v = await inputs2.nth(i).inputValue()
  if (v.includes('[SAVE-TEST]')) { nameInput2 = inputs2.nth(i); break }
}
await nameInput2.fill(`${original.name} [LOCAL-STALE]`)
await page.getByRole('button', { name: '保存修改', exact: true }).click()
await page.waitForTimeout(2000)
const body = await page.locator('body').innerText()
const afterConflict = await db.from('products').select('name').eq('id', original.id).maybeSingle()
console.log('conflict toast shown:', body.includes('刚被其他人保存过'))
console.log('external change kept:', afterConflict.data?.name === `${original.name} [EXTERNAL]`)
console.log('editor still open:', await page.getByRole('button', { name: '保存修改', exact: true }).count() > 0)
await page.screenshot({ path: 'shots/e2e-save-conflict.png' })
await db.from('products').update({ name: original.name }).eq('id', original.id)
console.log('restored:', (await db.from('products').select('name').eq('id', original.id).maybeSingle()).data?.name === original.name)
console.log('errors:', errors.slice(0, 3))
await browser.close()
