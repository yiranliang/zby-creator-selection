#!/usr/bin/env node
/**
 * 清理孤儿档期（deals 里 sku 已不存在于 products）
 * ═══════════════════════════════════════════════
 *
 *   npm run deals:orphans            # 只列出（默认，不写库）
 *   npm run deals:orphans -- --force # 真的删掉
 *
 * 为什么需要
 * ──────────
 * deals 表按 sku 存、没有 brand_id；sku 在全库唯一，所以"品牌页的档期"
 * 是通过商品 sku 集合过滤出来的（见 PeriodsPage）。商品删掉后，deals 行
 * 不会自动消失 —— 它只出现在全品牌总览里，点不进商品、也改不了，纯噪音。
 *
 * 安全线
 * ──────
 * · 默认 dry-run；没有 --force 一律不写；
 * · 读不到商品（0 行）直接中止 —— 否则一次网络故障会把所有档期当孤儿删光；
 * · 只删 sku 完全匹配不上的行，不做模糊匹配。
 */

import { loadEnv, printTarget, readArgs, connectAdmin, out, pad, die } from './cli-common.mjs'

const args = readArgs()

async function fetchAll(supabase, table, columns) {
  const pageSize = 1000
  const rows = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from(table).select(columns).range(from, from + pageSize - 1)
    if (error) die(`读 ${table} 失败 —— ${error.message}`)
    rows.push(...(data || []))
    if (!data || data.length < pageSize) break
  }
  return rows
}

const envPath = loadEnv(args.get('env', ''))
printTarget(envPath)

const { supabase } = await connectAdmin()

const products = await fetchAll(supabase, 'products', 'sku')
const skus = new Set(products.map((row) => String(row.sku ?? '').trim()).filter(Boolean))

if (!skus.size) {
  die('商品表读到 0 条 —— 中止，避免把所有档期误判成孤儿')
}

out(`商品 ${skus.size} 个 sku，读取档期…`)

const deals = await fetchAll(supabase, 'deals', 'id, sku, sale_start, sale_end, is_campaign, sub_tag')

const orphans = deals.filter((row) => !skus.has(String(row.sku ?? '').trim()))

if (!orphans.length) {
  out(`\n✓ 没有孤儿档期（档期 ${deals.length} 条，全部能对上商品）`)
  process.exit(0)
}

out(`\n发现 ${orphans.length} 条孤儿档期（共 ${deals.length} 条）：\n`)
out(`  ${pad('货号', 14)}${pad('开始', 22)}${pad('结束', 22)}归属`)
for (const row of orphans.slice(0, 100)) {
  out(
    `  ${pad(row.sku, 14)}${pad(String(row.sale_start || '').slice(0, 19), 22)}${pad(
      String(row.sale_end || '').slice(0, 19),
      22,
    )}${row.is_campaign ? '大促' : '常规'}`,
  )
}
if (orphans.length > 100) out(`  …还有 ${orphans.length - 100} 条`)

if (!args.has('force')) {
  out('\n干跑结束。确认无误后加 --force 真正删除：')
  out('  npm run deals:orphans -- --force')
  process.exit(0)
}

out('\n开始删除…')
let removed = 0
for (const row of orphans) {
  const { error } = await supabase.from('deals').delete().eq('id', row.id)
  if (error) die(`删除 ${row.sku} 的档期失败 —— ${error.message}`)
  removed += 1
}

const after = await fetchAll(supabase, 'deals', 'id')
out(`\n✓ 已删除 ${removed} 条孤儿档期，剩余 ${after.length} 条`)
