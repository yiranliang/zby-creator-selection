import { mkdirSync, writeFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

const APPLY = process.argv.includes('--apply')
loadEnv()
const { supabase } = await connectAdmin()

const products = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase
    .from('products')
    .select('id, sku, sold_out_variants')
    .eq('brand_id', 'ctg')
    .range(from, from + 499)
  if (error) throw new Error(error.message)
  products.push(...(data || []))
  if (!data || data.length < 500) break
}
const bySku = new Map(products.map((p) => [String(p.sku), p]))

const plans = []
for (const sku of bySku.keys()) {
  const { data, error } = await supabase
    .from('asins')
    .select('sku, variants')
    .eq('sku', sku)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data?.variants) continue
  const seen = new Map()
  const drop = []
  for (const [key, raw] of Object.entries(data.variants)) {
    const value = String(raw || '').trim()
    if (!value) continue
    if (seen.has(value)) drop.push({ key, value, kept: seen.get(value) })
    else seen.set(value, key)
  }
  if (drop.length) plans.push({ sku, productId: bySku.get(String(sku)).id, drop })
}

console.log('products to clean:', plans.length, '| duplicate entries:', plans.reduce((n, p) => n + p.drop.length, 0))
for (const p of plans.slice(0, 6)) {
  console.log(p.sku, p.drop.slice(0, 3).map((d) => `${d.key}（保留 ${d.kept}）`).join('、'))
}

if (!APPLY) {
  console.log('dry-run：加 --apply 才写库')
  process.exit(0)
}

mkdirSync('backups', { recursive: true })
writeFileSync('backups/pre-ctg-dedupe-asins.json', JSON.stringify(plans, null, 1), 'utf8')

let cleaned = 0
for (const p of plans) {
  const { data } = await supabase.from('asins').select('variants').eq('sku', p.sku).maybeSingle()
  const variants = { ...(data?.variants || {}) }
  for (const d of p.drop) delete variants[d.key]
  const { error } = await supabase.from('asins').update({ variants }).eq('sku', p.sku)
  if (error) throw new Error(error.message)

  const product = bySku.get(String(p.sku))
  if (Array.isArray(product.sold_out_variants) && product.sold_out_variants.length) {
    const dropped = new Set(p.drop.map((d) => d.key.toLowerCase()))
    const next = product.sold_out_variants.filter((key) => !dropped.has(String(key).toLowerCase()))
    if (next.length !== product.sold_out_variants.length) {
      await supabase.from('products').update({ sold_out_variants: next }).eq('id', product.id)
    }
  }
  cleaned += 1
}
console.log('cleaned products:', cleaned)
