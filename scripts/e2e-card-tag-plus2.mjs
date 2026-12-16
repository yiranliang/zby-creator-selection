import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(3500)
const skip = page.locator('button', { hasText: /^Skip$/ }).first()
if (await skip.count()) {
  await skip.click()
  await page.waitForTimeout(800)
}
const search = page.locator('input[type="search"], input[placeholder*="Search"], input[aria-label*="Search"]').first()
if (await search.count()) {
  await search.fill('C8P484')
  await page.waitForTimeout(2500)
}
await page.screenshot({ path: 'shots/e2e-card-tag-plus.png' })
const card = page.locator('article').first()
if (await card.count()) {
  console.log('card:', (await card.innerText()).replace(/\s+/g, ' ').slice(0, 200))
  console.log('plus:', (await page.locator('button[aria-label^="Choose options for"]').count()) > 0)
}
await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load' })
await page.waitForTimeout(3500)
const skip2 = page.locator('button', { hasText: /^Skip$/ }).first()
if (await skip2.count()) {
  await skip2.click()
  await page.waitForTimeout(800)
}
await page.screenshot({ path: 'shots/e2e-nav-new.png' })
console.log('errors:', errors.slice(0, 3))
await browser.close()
