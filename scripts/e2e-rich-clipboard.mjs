import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
const page = await context.newPage()
await page.goto('http://localhost:5199/', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(1500)
const result = await page.evaluate(async () => {
  const mod = await import('/src/utils/clipboard.js')
  const html = mod.selectionListHtml(
    { items: [{ name: 'Hoodie', specText: 'Black / S', qty: 2, asin: 'B0AAAAAAAA' }] },
    { header: 'Creator: Demo\nCode: zby-abcde' },
  )
  const ok = await mod.copyToClipboard(
    'Creator: Demo\nCode: zby-abcde\nHoodie (Black / S) × 2 - https://www.amazon.com/dp/B0AAAAAAAA',
    { html },
  )
  const items = await navigator.clipboard.read()
  const types = items[0].types
  const htmlOut = types.includes('text/html') ? await (await items[0].getType('text/html')).text() : ''
  const textOut = types.includes('text/plain') ? await (await items[0].getType('text/plain')).text() : ''
  return { ok, types, htmlOut, textOut, generated: html }
})
console.log('copy ok:', result.ok)
console.log('types:', result.types)
console.log('html contains anchor:', result.htmlOut.includes('<a href="https://www.amazon.com/dp/B0AAAAAAAA"'))
console.log('html snippet:', result.htmlOut.slice(0, 260))
console.log('plain still has URL:', result.textOut.includes('https://www.amazon.com/dp/B0AAAAAAAA'))
await browser.close()
