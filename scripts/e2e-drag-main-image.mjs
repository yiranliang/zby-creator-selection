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

for (const sku of ['C8P484', 'H9B467', 'J7K412']) {
  await page.locator('input[placeholder*="搜索货号"]').first().fill(sku)
  await page.waitForTimeout(1800)
  const edit = page.locator('button[aria-label^="Edit"]').first()
  if (!(await edit.count())) {
    console.log(sku, 'no edit button')
    continue
  }
  await edit.click()
  await page.waitForTimeout(2500)
  const cards = page.locator('[data-drag-colour]')
  const count = await cards.count()
  let withImg = 0
  for (let i = 0; i < count; i += 1) {
    const hasImg = await cards.nth(i).locator('img').count()
    if (hasImg) withImg += 1
  }
  const source = cards.filter({ has: page.locator('img') }).first()
  const target = page.locator('[data-main-image-drop]')
  if (await source.count()) {
    await source.dragTo(target)
    await page.waitForTimeout(1000)
    const body = (await page.textContent('body'))?.replace(/\s+/g, ' ')
    console.log(sku, 'cards', count, 'withImg', withImg, '| toast:', body?.match(/主图[^ ]*/)?.[0] || 'none')
  } else {
    console.log(sku, 'cards', count, 'withImg', withImg, '| no draggable image')
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  const close = page.locator('button[aria-label="关闭"], button[aria-label="Close"]').first()
  if (await close.count()) {
    await close.click({ force: true }).catch(() => {})
    await page.waitForTimeout(400)
  }
}
console.log('errors:', errors.slice(0, 3))
await browser.close()
