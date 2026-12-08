#!/usr/bin/env node
/**
 * 清空某个品牌的商品（连同它的 ASIN / 额外分类 / 秒杀档期）
 *   npm run brand:clear -- --brand=ctg            # 预演
 *   npm run brand:clear -- --brand=ctg --apply    # 真删
 */

import { loadEnv, printTarget, readArgs, connectAdmin, out, die } from './cli-common.mjs'

const args = readArgs()
const brand = String(args.get('brand', '')).trim().toLowerCase()
if (!brand) die('缺少 --brand=ctg')
const apply = args.has('apply')

const envPath = loadEnv(args.get('env', ''))
printTarget(envPath)
const { supabase } = await connectAdmin()

const { data: products, error } = await supabase
  .from('products')
  .select('id, sku, name')
  .eq('brand_id', brand)
if (error) die(error.message)

out(`品牌 ${brand}：${products.length} 件商品`)
if (!products.length) process.exit(0)

const ids = products.map((row) => String(row.id))
const skus = [...new Set(products.map((row) => String(row.sku || '').trim()).filter(Boolean))]

/* 关联表的计数（只报告） */
const counts = {}
for (const [table, column, values] of [
  ['product_categories', 'product_id', ids],
  ['asins', 'sku', skus],
  ['deals', 'sku', skus],
]) {
  const { count, error: countError } = await supabase
    .from(table)
    .select('*', { count: 'exact', head: true })
    .in(column, values.slice(0, 1000))
  counts[table] = countError ? `? ${countError.message}` : count
}
out(`关联数据：${JSON.stringify(counts)}`)

if (!apply) {
  out('\n预演结束。确认后加 --apply 真正删除。')
  process.exit(0)
}

const CHUNK = 200
const chunk = (list) => {
  const out = []
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK))
  return out
}

/* 1. 额外分类（products 删除时也会级联，这里显式删更直观） */
for (const part of chunk(ids)) {
  const { error: e } = await supabase.from('product_categories').delete().in('product_id', part)
  if (e) die(`product_categories 删除失败：${e.message}`)
}

/* 2. 商品本体 */
let removed = 0
for (const part of chunk(ids)) {
  const { error: e } = await supabase.from('products').delete().in('id', part)
  if (e) die(`商品删除失败：${e.message}`)
  removed += part.length
  out(`  已删除商品 ${removed}/${ids.length}`)
}

/* 3. ASIN 映射 */
for (const part of chunk(skus)) {
  const { error: e } = await supabase.from('asins').delete().in('sku', part)
  if (e) die(`asins 删除失败：${e.message}`)
}

/* 4. 秒杀档期 */
if (skus.length) {
  for (const part of chunk(skus)) {
    const { error: e } = await supabase.from('deals').delete().in('sku', part)
    if (e) die(`deals 删除失败：${e.message}`)
  }
}

const { count: left } = await supabase
  .from('products')
  .select('*', { count: 'exact', head: true })
  .eq('brand_id', brand)
out(`\n✓ 已删除 ${removed} 件商品、${skus.length} 个货号的 ASIN/档期。品牌剩余 ${left ?? 0} 件。`)
