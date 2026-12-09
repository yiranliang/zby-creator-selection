#!/usr/bin/env node
/**
 * 只读冒烟测试
 *   node scripts/smoke-readonly.mjs [baseUrl]
 *
 * 不写数据库：只打开前台几个品牌页 + 后台登录/大厅/商品库/设置弹窗，
 * 收集 console error / pageerror / 失败的请求。
 */

import { chromium } from 'playwright-core'
import { ADMIN_EMAIL, ADMIN_PASSWORD, hasAdminCredentials } from './unlock.mjs'

const base = (process.argv[2] || 'http://localhost:5173').replace(/\/$/, '')
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'

const IGNORE = [
  /favicon/i,
  /amazon|media-amazon|ssl-images/i,
  /unsplash|cloudinary/i,
  /net::ERR_ABORTED/i,
  /Download the React DevTools/i,
  /WebSocket/i,
]

const problems = []
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()

page.on('console', (message) => {
  if (message.type() !== 'error') return
  const text = message.text()
  if (IGNORE.some((re) => re.test(text))) return
  problems.push(`console: ${text.slice(0, 200)}`)
})
page.on('pageerror', (error) => problems.push(`pageerror: ${String(error.message).slice(0, 200)}`))
page.on('requestfailed', (request) => {
  const url = request.url()
  if (IGNORE.some((re) => re.test(url))) return
  problems.push(`request failed: ${url.slice(0, 160)} ${request.failure()?.errorText || ''}`)
})

const results = []
const check = async (name, fn) => {
  try {
    await fn()
    results.push(`✓ ${name}`)
  } catch (error) {
    results.push(`✗ ${name} — ${error.message}`)
  }
}

const visit = async (path, wait = 4000) => {
  await page.goto(`${base}${path}`, { waitUntil: 'load', timeout: 60000 })
  await page.waitForTimeout(wait)
}

await check('前台首页（品牌大厅）', async () => {
  await visit('/')
  const text = await page.textContent('body')
  if (!/COUTGO|CICY BELL|SAODIMALLSU/i.test(text || '')) throw new Error('品牌卡片没渲染')
})

for (const brand of ['sdms', 'ctg', 'ccb', 'tkn']) {
  await check(`前台品牌页 ${brand}`, async () => {
    await visit(`/?brand=${brand}&from=all`)
    const text = await page.textContent('body')
    if (!/CATEGORY|COLLECTION|BRAND/i.test(text || '')) throw new Error('页面内容为空')
  })
}

await check('商品详情弹层', async () => {
  await visit('/?brand=sdms&from=all', 9000)
  const card = page.locator('article').first()
  if (!(await card.count())) throw new Error('没有商品卡片')
  await card.locator('button').last().click({ force: true })
  await page.waitForTimeout(1500)
})

await check('后台登录', async () => {
  if (!hasAdminCredentials()) throw new Error('缺少 SUPABASE_ADMIN_EMAIL/PASSWORD')
  await visit('/#/admin', 3000)
  const email = page.locator('input[type="email"], input[name="email"]').first()
  if (!(await email.count())) throw new Error('没有登录表单')
  await email.fill(ADMIN_EMAIL)
  const password = page.locator('input[type="password"]').first()
  await password.fill(ADMIN_PASSWORD)
  await page.locator('button[type="submit"], button:has-text("登录"), button:has-text("Sign in")').first().click()
  await page.waitForTimeout(9000)
  const text = await page.textContent('body')
  if (/密码|password/i.test(text || '') && !/品牌大厅/.test(text || '')) throw new Error('登录未成功')
})

await check('后台品牌大厅', async () => {
  await visit('/#/admin/brands', 3000)
  const text = await page.textContent('body')
  if (!/品牌大厅/.test(text || '')) throw new Error('品牌大厅没渲染')
})

for (const brand of ['sdms', 'ctg', 'ccb', 'tkn']) {
  await check(`后台商品库 ${brand}`, async () => {
    await visit(`/#/admin/brands/${brand}/products`, 9000)
    const text = await page.textContent('body')
    if (!/商品库|共 \d+ 件/.test(text || '')) throw new Error('商品库没渲染')
  })
}

await check('后台设置弹窗', async () => {
  await visit('/#/admin/brands/ctg/products', 4000)
  const settings = page.locator('button:has-text("设置")').first()
  if (!(await settings.count())) throw new Error('没有设置按钮')
  await settings.click()
  await page.waitForTimeout(1500)
  const tab = page.locator('button:has-text("商品设置")').first()
  if (await tab.count()) {
    await tab.click()
    await page.waitForTimeout(800)
  }
  const text = await page.textContent('body')
  if (!/分类与分组顺序/.test(text || '')) throw new Error('设置弹窗没打开')
  await page.keyboard.press('Escape')
})

await browser.close()

console.log(results.join('\n'))
console.log('\n问题：')
if (!problems.length) {
  console.log('  （无）')
} else {
  for (const item of [...new Set(problems)].slice(0, 20)) console.log(`  · ${item}`)
}
process.exit(results.some((line) => line.startsWith('✗')) || problems.length ? 1 : 0)
