import XLSX from 'xlsx'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const rows = [
  ['货号', '货号标题', 'asin', '颜色', '尺寸', 'asin图片'],
  ['ZZTEST01', 'Test Duplicate ASIN Import Product', 'B0TEST0001', 'Black', 'S', ''],
  ['ZZTEST01', 'Test Duplicate ASIN Import Product', 'B0TEST0001', 'White', 'M', ''],
]
const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet1')
XLSX.writeFile(wb, 'shots/__test-duplicate-asin.xlsx')

const envText = readFileSync('.env', 'utf8')
const pick = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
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
await page.locator('input[data-file-role="products"]').setInputFiles('shots/__test-duplicate-asin.xlsx')
await page.waitForTimeout(3500)
const body = await page.locator('body').innerText()
console.log('duplicate warning shown:', /ASIN 被多个变体共用/.test(body))
console.log('asin fix inputs:', await page.locator('input[placeholder="正确的 ASIN"]').count())
console.log('error boundary shown:', /This tab could not be displayed|asinFixes is not defined/.test(body))
console.log('errors:', errors.slice(0, 3))
await page.screenshot({ path: 'shots/e2e-import-duplicate-asin.png' })
await browser.close()
