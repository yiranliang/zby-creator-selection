#!/usr/bin/env node
/**
 * 清理 ASIN 变体 key（只处理不在商品规格组合里的 key）
 *   npm run fix:asin-keys            # 预演
 *   npm run fix:asin-keys -- --apply # 写入
 *
 * 规则：
 *   1. 中文颜色 → 英文（scripts/colour-map.mjs）后能对上规格 → 改名保留；
 *   2. 仍对不上的 → 删除（这些 key 前台本来就读不到，留着只会造成"缺 ASIN"假象）。
 */

import { loadEnv, connectAdmin, out, die, readArgs } from './cli-common.mjs'
import { translateColour } from './colour-map.mjs'

const args = readArgs()
const apply = args.has('apply')

loadEnv()
const { supabase } = await connectAdmin()

const { data: products, error } = await supabase.from('products').select('id, sku, specs')
if (error) die(error.message)
const { data: asins, error: asinError } = await supabase.from('asins').select('sku, variants')
if (asinError) die(asinError.message)

const combosOf = (product) => {
  const specs = product.specs || {}
  const colours = specs.Colour || specs.Color || []
  const sizes = specs.Size || []
  if (!colours.length && !sizes.length) return new Set()
  if (!sizes.length) return new Set(colours.map((c) => `${c}|`))
  if (!colours.length) return new Set(sizes.map((s) => `|${s}`))
  const set = new Set()
  for (const c of colours) for (const s of sizes) set.add(`${c}|${s}`)
  return set
}

const bySku = new Map(products.map((row) => [String(row.sku || '').trim(), row]))
let renamed = 0
let dropped = 0
let touched = 0

for (const row of asins || []) {
  const sku = String(row.sku || '').trim()
  const product = bySku.get(sku)
  if (!product) continue
  const combos = combosOf(product)
  const variants = row.variants || {}
  const next = {}
  let changed = false

  for (const [key, value] of Object.entries(variants)) {
    if (combos.has(key)) {
      next[key] = value
      continue
    }
    const [colour, ...rest] = String(key).split('|')
    const candidate = `${translateColour(colour)}|${rest.join('|')}`
    if (combos.has(candidate) && !next[candidate]) {
      next[candidate] = value
      renamed += 1
      changed = true
    } else {
      dropped += 1
      changed = true
    }
  }

  if (!changed) continue
  touched += 1
  if (apply) {
    const { error: updateError } = await supabase.from('asins').update({ variants: next }).eq('sku', sku)
    if (updateError) die(`${sku} 更新失败：${updateError.message}`)
  }
}

out(`涉及货号 ${touched} · 改名保留 ${renamed} 个 key · 删除 ${dropped} 个 key`)
if (!apply) out('预演结束；加 --apply 才写入。')
