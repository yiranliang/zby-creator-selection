import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1402, height: 800 } })
await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(4500)
const skip = page.locator('button', { hasText: /^Skip$/ }).first()
if (await skip.count()) await skip.click()
const surprise = page.getByRole('button', { name: /SURPRISE ME/i }).first()
if (await surprise.count()) {
  await surprise.click()
  await page.waitForTimeout(1200)
}
const button = page.locator('[data-shuffle]').first()
const breadcrumb = page.locator('nav[aria-label="Breadcrumb"]').first()
console.log('shuffle count:', await button.count())
if (await button.count()) {
  const b = await button.boundingBox()
  const c = await breadcrumb.boundingBox()
  console.log('breadcrumb:', c, 'shuffle:', b)
  console.log('not covered vertically:', b && c ? b.y >= c.y + c.height - 1 : null)
  console.log('button text:', (await button.innerText()).trim())
}
await page.screenshot({ path: 'shots/e2e-featured-shuffle.png', fullPage: false })
await browser.close()
