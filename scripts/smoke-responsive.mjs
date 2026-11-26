import { chromium } from 'playwright-core'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = process.env.BASE_URL || 'http://localhost:5173'
const widths = [390, 768, 1440]
const paths = ['/', '/?brand=ccb', '/#/admin/brands/sdms/products']

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await browser.newPage()
const errors = []

for (const width of widths) {
  await page.setViewportSize({ width, height: 900 })
  for (const path of paths) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    const crash = await page.getByText('This page could not be displayed').count()
    console.log(`${width}px ${path}: overflow=${overflow} crash=${crash}`)
    if (overflow > 2) errors.push(`${width}px ${path} overflow ${overflow}`)
    if (crash) errors.push(`${width}px ${path} crash`)
  }
}

console.log('issues:', errors.length ? errors.join(' | ') : 'none')
await browser.close()
process.exit(errors.length ? 1 : 0)
