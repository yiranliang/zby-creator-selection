import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const env = readFileSync('.env', 'utf8')
const pick = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || ''
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'

const legacy = 'sdm-7.guest.s31Q,1Q,2L,2L,2L,2X,2X,2X,3K,3K,3K,43,43,6E,6E.n.JB3gQWTdrmNB02._.1xTsQ3.eqOCgLHw'
const broken = legacy.replace('sdm-', 'sdm') // 模拟复制时丢了连字符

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

await page.goto('http://localhost:5199/#/admin', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)

for (const [label, code, shot] of [
  ['缺连字符的老码', broken, 'shots/code-missing-dash.png'],
  ['正常老码', legacy, 'shots/code-legacy-ok.png'],
]) {
  const input = page.locator('input[placeholder*="粘贴选品码"]')
  await input.fill(code)
  await page.locator('button', { hasText: '查询' }).first().click()
  await page.waitForTimeout(2200)
  const body = await page.locator('body').innerText()
  const ok = body.includes('选款详情')
  console.log(`${label}: ${ok ? '解析成功' : '失败'} ${ok ? '' : body.split('\n').find((l) => l.includes('选款码'))}`)
  await page.screenshot({ path: shot })

  const again = page.locator('button', { hasText: '再查一个' })
  if (await again.count()) {
    await again.first().click()
    await page.waitForTimeout(700)
  }
}

console.log('页面错误:', logs.length ? logs.join('\n') : 'none')
await browser.close()
