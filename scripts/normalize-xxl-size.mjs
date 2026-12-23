import { mkdirSync, writeFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

const APPLY = process.argv.includes('--apply')
loadEnv()
const { supabase } = await connectAdmin()

const products = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase
    .from('products')
    .select('id, sku, specs, spec_order, sold_out_variants, variant_ids')
    .range(from, from + 499)
  if (error) throw new Error(error.message)
  products.push(...(data || []))
  if (!data || data.length < 500) break
}
const asinRows = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('asins').select('sku, variants').range(from, from + 499)
  if (error) throw new Error(error.message)
  asinRows.push(...(data || []))
  if (!data || data.length < 500) break
}
const asinBySku = new Map(asinRows.map((row) => [String(row.sku), row.variants || {}]))

const has2xl = (value) => /^2xl$/i.test(String(value ?? '').trim())
const hasXxl = (value) => /^xxl$/i.test(String(value ?? '').trim())

function normaliseSizeList(list) {
  if (!Array.isArray(list)) return { list, changed: false }
  const existingXxl = list.some(hasXxl)
  const out = []
  let changed = false
  for (const value of list) {
    if (has2xl(value)) {
      changed = true
      if (existingXxl) continue
      out.push('XXL')
      continue
    }
    if (hasXxl(value) && value !== 'XXL') {
      changed = true
      out.push('XXL')
      continue
    }
    out.push(value)
  }
  const deduped = []
  for (const value of out) if (!deduped.includes(value)) deduped.push(value)
  if (deduped.length !== list.length) changed = true
  return { list: deduped, changed }
}

function normaliseVariantMap(variants) {
  const source = variants && typeof variants === 'object' && !Array.isArray(variants) ? variants : {}
  const out = {}
  let changed = false
  const conflicts = []
  for (const [key, value] of Object.entries(source)) {
    const match = key.match(/^(.*)\|(2XL)$/i)
    if (!match) {
      out[key] = value
      continue
    }
    changed = true
    const target = `${match[1]}|XXL`
    const incoming = String(value || '').trim()
    const current = String(source[target] ?? '').trim()
    if (current && incoming && current !== incoming) {
      conflicts.push({ from: key, to: target, current, incoming })
      out[key] = value
      continue
    }
    if (incoming) out[target] = value
  }
  return { variants: out, changed, conflicts }
}

function normaliseSoldOut(list) {
  if (!Array.isArray(list)) return { list, changed: false }
  let changed = false
  const out = []
  for (const key of list) {
    const next = String(key).replace(/\|2XL$/i, '|XXL')
    if (next !== key) changed = true
    if (!out.includes(next)) out.push(next)
  }
  return { list: out, changed }
}

function normaliseVariantIds(ids) {
  if (!ids || typeof ids !== 'object' || Array.isArray(ids)) return { ids, changed: false }
  let changed = false
  const out = {}
  for (const [key, token] of Object.entries(ids)) {
    const target = key.replace(/(\|?)Size=2XL(?=\||$)/i, '$1Size=XXL')
    if (target !== key) changed = true
    if (!out[target]) out[target] = token
  }
  return { ids: out, changed }
}

const plans = []
for (const product of products) {
  const specs = { ...(product.specs || {}) }
  const sizeResult = normaliseSizeList(specs.Size)
  if (sizeResult.changed) specs.Size = sizeResult.list

  const specOrder = { ...(product.spec_order || {}) }
  const orderResult = normaliseSizeList(specOrder.Size)
  if (orderResult.changed) specOrder.Size = orderResult.list

  const soldOutResult = normaliseSoldOut(product.sold_out_variants)
  const variantIdResult = normaliseVariantIds(product.variant_ids)
  const variants = asinBySku.get(String(product.sku)) || {}
  const asinResult = normaliseVariantMap(variants)

  const changed =
    sizeResult.changed || orderResult.changed || soldOutResult.changed || variantIdResult.changed || asinResult.changed
  if (!changed) continue
  if (asinResult.conflicts.length) {
    throw new Error(
      `${product.sku}: conflicting ASINs for 2XL/XXL: ` +
        asinResult.conflicts.map((c) => `${c.from}(${c.incoming}) vs ${c.to}(${c.current})`).join(', '),
    )
  }
  plans.push({
    product,
    specs,
    specOrder,
    soldOut: soldOutResult.list,
    variantIds: variantIdResult.ids,
    variants: asinResult.variants,
    asinsChanged: asinResult.changed,
    fields: {
      specs: { from: product.specs, to: specs },
      spec_order: { from: product.spec_order, to: specOrder },
      sold_out_variants: { from: product.sold_out_variants, to: soldOutResult.list },
      variant_ids: { from: product.variant_ids, to: variantIdResult.ids },
    },
  })
}

console.log('products to normalize:', plans.length)
for (const plan of plans.slice(0, 10)) {
  console.log(`${plan.product.sku}: Size ${JSON.stringify(plan.product.specs?.Size)} → ${JSON.stringify(plan.specs.Size)}`)
}

if (!APPLY) {
  console.log('dry-run: add --apply to write')
  process.exit(0)
}

mkdirSync('backups', { recursive: true })
writeFileSync(
  'backups/pre-normalize-xxl-size.json',
  JSON.stringify(
    plans.map((plan) => ({
      id: plan.product.id,
      sku: plan.product.sku,
      specs: plan.product.specs,
      spec_order: plan.product.spec_order,
      sold_out_variants: plan.product.sold_out_variants,
      variant_ids: plan.product.variant_ids,
      variants: asinBySku.get(String(plan.product.sku)) || {},
    })),
    null,
    1,
  ),
  'utf8',
)

for (let i = 0; i < plans.length; i += 40) {
  const slice = plans.slice(i, i + 40)
  await Promise.all(
    slice.map((plan) =>
      supabase
        .from('products')
        .update({
          specs: plan.specs,
          spec_order: plan.specOrder,
          sold_out_variants: plan.soldOut,
          variant_ids: plan.variantIds,
        })
        .eq('id', plan.product.id),
    ),
  )
  await Promise.all(
    slice
      .filter((plan) => plan.asinsChanged)
      .map((plan) => supabase.from('asins').update({ variants: plan.variants }).eq('sku', plan.product.sku)),
  )
}
console.log('applied:', plans.length)
