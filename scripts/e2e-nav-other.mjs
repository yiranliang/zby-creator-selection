import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
await page.goto('http://localhost:5199/?brand=sdms', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(4500)
const skip = page.locator('button', { hasText: /^Skip$/ }).first()
if (await skip.count()) await skip.click()
await page.waitForTimeout(500)
const nav = (await page.locator('header').innerText()).replace(/\s+/g, ' ')
console.log('header:', nav.slice(0, 220))
console.log('has OTHER:', /\bOTHER\b/.test(nav))
await browser.close()
