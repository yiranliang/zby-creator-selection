import { chromium } from 'playwright-core'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'

/* 模拟：红人已经选了一件商品（存在本地），之后这件商品在后台被删除。
 * 存储里的行指向一个不存在的 productId —— 与"删除后她再打开页面"等价。 */
const lines = [
  {
    productId: 'p999999',
    key: 'Red|M',
    specs: { Colour: 'Red', Size: 'M' },
    qty: 2,
  },
]

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const logs = []
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))

await page.addInitScript((payload) => {
  window.localStorage.setItem(
    'mako_lines_v1',
    JSON.stringify({ v: 2, updatedAt: Date.now(), lines: payload }),
  )
}, lines)

await page.goto('http://localhost:5199/', { waitUntil: 'networkidle' })
await page.waitForTimeout(2500)
const skip = page.locator('text=Skip')
if (await skip.count()) {
  await skip.first().click()
  await page.waitForTimeout(600)
}

await page.waitForTimeout(1200)
await page.screenshot({ path: 'shots/deleted-product-storefront.png' })

const text = await page.locator('body').innerText()
const tail = text.split('\n').filter(Boolean).slice(-6)
console.log('底部栏:', tail.join(' | '))

const generateDisabled = await page
  .locator('button', { hasText: /Generate my code/i })
  .first()
  .isDisabled()
  .catch(() => 'n/a')
console.log('Generate my code 是否禁用:', generateDisabled)

const stored = await page.evaluate(() => window.localStorage.getItem('mako_lines_v1'))
console.log('本地存储（应已被清掉这一行）:', stored)

console.log('页面错误:', logs.length ? logs.join('\n') : 'none')
await browser.close()
