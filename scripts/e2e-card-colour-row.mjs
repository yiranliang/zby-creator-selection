import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function open(sku, path) {
  await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load', timeout: 90000 })
  await page.waitForTimeout(3000)
  const skip = page.locator('button', { hasText: /^Skip$/ }).first()
  if (await skip.count()) {
    await skip.click()
    await page.waitForTimeout(500)
  }
  const search = page.locator('input[type="search"], input[placeholder*="Search"], input[aria-label*="Search"]').first()
  await search.fill(sku)
  await page.waitForTimeout(2000)
  await page.screenshot({ path })
  console.log(sku, 'select in card:', (await page.locator('article').first().innerText()).replace(/\s+/g, ' ').slice(0, 220))
}
await open('H9B467', 'shots/e2e-card-colour-row.png')
await open('C8P484', 'shots/e2e-card-select-inline.png')
console.log('errors:', errors.slice(0, 3))
await browser.close()
