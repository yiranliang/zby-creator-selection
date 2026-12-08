#!/usr/bin/env node
/**
 * 商品/ASIN 数据巡检（只读）
 *   npm run audit:catalog
 *
 * 检查：货号重复、无货号商品、空规格、ASIN 行与商品不匹配、
 * 商品没有任何 ASIN、变体 key 不在规格组合里（脏数据）。
 */

import { loadEnv, connectAdmin, out, die } from './cli-common.mjs'

loadEnv()
const { supabase } = await connectAdmin()

const { data: products, error } = await supabase.from('products').select('*')
if (error) die(error.message)
const { data: asins, error: asinError } = await supabase.from('asins').select('sku, variants')
if (asinError) die(asinError.message)

const bySku = new Map()
for (const row of products) {
  const sku = String(row.sku || '').trim()
  if (!bySku.has(sku)) bySku.set(sku, [])
  bySku.get(sku).push(row)
}

const dupSkus = [...bySku].filter(([sku, rows]) => sku && rows.length > 1)
const blankSku = products.filter((row) => !String(row.sku || '').trim())
const emptySpecs = products.filter((row) => {
  const specs = row.specs || {}
  return !Object.values(specs).some((values) => Array.isArray(values) && values.length)
})

const combosOf = (product) => {
  const specs = product.specs || {}
  const colours = specs.Colour || specs.Color || []
  const sizes = specs.Size || []
  const out = []
  if (!colours.length && !sizes.length) return out
  if (!sizes.length) return colours.map((c) => `${c}|`)
  if (!colours.length) return sizes.map((s) => `|${s}`)
  for (const c of colours) for (const s of sizes) out.push(`${c}|${s}`)
  return out
}

const asinBySku = new Map((asins || []).map((row) => [String(row.sku || '').trim(), row.variants || {}]))
const orphanAsins = (asins || []).filter((row) => !bySku.has(String(row.sku || '').trim()))
const noAsinProducts = products.filter((row) => !Object.keys(asinBySku.get(String(row.sku || '').trim()) || {}).length)
const staleVariantKeys = []
for (const product of products) {
  const sku = String(product.sku || '').trim()
  const combos = new Set(combosOf(product))
  const stored = asinBySku.get(sku) || {}
  const stale = Object.keys(stored).filter((key) => !combos.has(key))
  if (stale.length) staleVariantKeys.push({ sku, count: stale.length, sample: stale.slice(0, 3) })
}

const hidden = products.filter((row) => row.hidden === true).length

out(`商品 ${products.length} · ASIN 行 ${(asins || []).length} · 隐藏 ${hidden}`)
out(`重复货号 ${dupSkus.length}`)
out(`无货号商品 ${blankSku.length}`)
out(`空规格商品 ${emptySpecs.length}`)
out(`没有 ASIN 的商品 ${noAsinProducts.length}`)
out(`ASIN 行没有对应商品 ${orphanAsins.length}`)
out(`ASIN 变体 key 不在规格组合里 ${staleVariantKeys.length} 个货号`)

for (const item of staleVariantKeys.slice(0, 5)) out(`  · ${item.sku}：${item.count} 个（${item.sample.join(', ')}）`)
for (const item of orphanAsins.slice(0, 5)) out(`  · 孤儿 ASIN：${item.sku}`)
