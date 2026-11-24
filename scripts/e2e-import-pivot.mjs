import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'

const env = readFileSync('.env', 'utf8')
const pick = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const db = createClient(pick('VITE_SUPABASE_URL'), pick('VITE_SUPABASE_ANON_KEY'))
await db.auth.signInWithPassword({
  email: pick('SUPABASE_ADMIN_EMAIL'),
  password: pick('SUPABASE_ADMIN_PASSWORD'),
})
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'

const SKU = 'TEST-IMP-03'
const title = 'Saodimallsu Womens Pivot Test Cardigan Blue'

/* 透视（阶梯）形态：每个字段一行，表头前空两行，末尾一行 (空白) */
const staircase = [
  ['', '', '', '', '', ''],
  ['', '', '', '', '', ''],
  ['货号', 'asin', '颜色', '尺寸', 'asin图片', 'asin标题'],
  [SKU, '', '', '', '', ''],
  ['', 'B0PIVOT001', '', '', '', ''],
  ['', '', 'Blue', '', '', ''],
  ['', '', '', 'M', '', ''],
  ['', '', '', '', 'https://example.com/blue.jpg', ''],
  ['', '', '', '', '', title],
  ['', 'B0PIVOT002', '', '', '', ''],
  ['', '', 'Green', '', '', ''],
  ['', '', '', 'L', '', ''],
  ['', '', '', '', 'https://example.com/green.jpg', ''],
  ['', '', '', '', '', title],
  ['(空白)', '(空白)', '(空白)', '(空白)', '(空白)', '(空白)'],
]
const csvPath = 'shots/import-pivot.csv'
writeFileSync(csvPath, `\ufeff${staircase.map((r) => r.join(',')).join('\n')}\n`, 'utf8')

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
const logs = []
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))

await page.goto('http://localhost:5199/#/admin', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
if (await page.locator('text=Admin access').count()) {
  await page.locator('input[type="email"]').fill(pick('SUPABASE_ADMIN_EMAIL'))
  await page.locator('input[type="password"]').fill(pick('SUPABASE_ADMIN_PASSWORD'))
  await page.locator('button', { hasText: /Sign in/ }).first().click()
  await page.waitForTimeout(3800)
}

await page.goto('http://localhost:5199/#/admin/products', { waitUntil: 'networkidle' })
await page.waitForTimeout(2500)
await page.locator('button', { hasText: '批量导入' }).first().click()
await page.waitForTimeout(700)
await page.locator('input[type="file"]').setInputFiles(csvPath)
await page.waitForTimeout(1500)

const preview = await page.locator('body').innerText()
const at = preview.indexOf('导入预览')
console.log('预览:', preview.slice(at, at + 420).replace(/\n/g, ' | '))
await page.screenshot({ path: 'shots/import-pivot-preview.png' })

await page.locator('button', { hasText: /确认导入/ }).first().click()
await page.waitForTimeout(4500)
await browser.close()

const { data: product } = await db
  .from('products')
  .select('id, name, image, specs, variant_images, hidden')
  .eq('sku', SKU)
  .maybeSingle()
const { data: asins } = await db.from('asins').select('variants').eq('sku', SKU).maybeSingle()

console.log('新商品:', JSON.stringify(product))
console.log('asins:', JSON.stringify(asins?.variants))
console.log('页面错误:', logs.length ? logs.join('\n') : 'none')

/* 清理 */
if (product?.id) {
  await db.from('product_categories').delete().eq('product_id', product.id)
  await db.from('products').delete().eq('id', product.id)
}
await db.from('asins').delete().eq('sku', SKU)
console.log('已清理:', (await db.from('products').select('id').eq('sku', SKU).maybeSingle()).data === null)
