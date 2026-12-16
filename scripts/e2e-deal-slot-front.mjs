import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(4000)
const search = page.locator('input[type="search"], input[placeholder*="Search"], input[aria-label*="Search"]').first()
if (await search.count()) {
  await search.fill('H9B467')
  await page.waitForTimeout(2500)
}
const body1 = (await page.textContent('body'))?.replace(/\s+/g, ' ')
console.log('card deal text:', ['19.99', '41% OFF', 'SALE', 'DEAL'].filter((t) => body1?.toUpperCase().includes(t)))
const card = page.locator('article, button').filter({ hasText: 'Cable Short Sleeve Sweaters' }).first()
if (await card.count()) {
  await card.click()
  await page.waitForTimeout(2000)
  const body2 = (await page.textContent('body'))?.replace(/\s+/g, ' ')
  console.log('detail deal:', ['19.99', '41% OFF', 'Sold out', 'Choose size'].map((t) => `${t}=${body2?.includes(t)}`))
}
console.log('errors:', errors.slice(0, 3))
await browser.close()
