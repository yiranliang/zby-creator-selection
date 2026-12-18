import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const db = createClient(pick('VITE_SUPABASE_URL'), pick('VITE_SUPABASE_ANON_KEY'))
await db.auth.signInWithPassword({ email: pick('SUPABASE_ADMIN_EMAIL'), password: pick('SUPABASE_ADMIN_PASSWORD') })
const { data: beforeRow } = await db.from('products').select('name').eq('sku', 'C8P484').maybeSingle()

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(4000)
const skip = page.locator('button', { hasText: /^Skip$/ }).first()
if (await skip.count()) await skip.click()
const search = page.locator('input[type="search"], input[placeholder*="Search"], input[aria-label*="Search"]').first()
await search.fill('C8P484')
await page.waitForTimeout(2000)
const beforeText = (await page.locator('body').innerText()).match(/Heart Skirt[^\n]*/)?.[0]
console.log('before:', beforeText)

const testName = `${beforeRow.name} [REALTIME TEST]`
await db.from('products').update({ name: testName }).eq('sku', 'C8P484')
await page.waitForTimeout(4000)
const afterBody = await page.locator('body').innerText()
console.log('updated without reload:', afterBody.includes('[REALTIME TEST]'))
await page.screenshot({ path: 'shots/e2e-realtime-storefront.png' })

await db.from('products').update({ name: beforeRow.name }).eq('sku', 'C8P484')
await page.waitForTimeout(1500)
console.log('restored:', !(await page.locator('body').innerText()).includes('[REALTIME TEST]'))
console.log('errors:', errors.slice(0, 3))
await browser.close()
