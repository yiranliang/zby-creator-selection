import { mkdirSync, writeFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

const APPLY = process.argv.includes('--apply')
loadEnv()
const { supabase } = await connectAdmin()

const products = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('products').select('id, sku, brand_id, specs, variant_images').range(from, from + 499)
  if (error) throw new Error(error.message)
  products.push(...(data || []))
  if (!data || data.length < 500) break
}
const asins = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('asins').select('sku, variants').range(from, from + 499)
  if (error) throw new Error(error.message)
  asins.push(...(data || []))
  if (!data || data.length < 500) break
}
const asinBySku = new Map(asins.map((row) => [String(row.sku), row.variants || {}]))

const norm = (value) => String(value || '').trim().toLowerCase()
const alias = (value) => {
  const text = norm(value)
  if (/^creamy? white$/.test(text)) return 'cream white'
  if (/^(solid|pure) black$/.test(text)) return 'black'
  if (text === 'leopard') return 'leopard print'
  if (text === 'champagne gold') return 'champagne'
  return text
}
const related = (a, b) => {
  const x = norm(a)
  const y = norm(b)
  if (!x || !y || x === y) return false
  if (alias(a) === alias(b)) return true
  if (x.startsWith(y + ' ') || y.startsWith(x + ' ')) return true
  const strip = (s) => s.replace(/ (gold|light|dark|print)$/, '')
  return strip(x) === strip(y)
}

const plans = []
for (const product of products) {
  const specs = { ...(product.specs || {}) }
  const colourKey = Object.keys(specs).find((key) => /colour|color/i.test(key))
  if (!colourKey) continue
  const colours = Array.isArray(specs[colourKey]) ? specs[colourKey].map(String) : []
  if (colours.length < 2) continue
  const variants = asinBySku.get(String(product.sku)) || {}
  const asinColours = new Set(Object.keys(variants).map((key) => key.split('|')[0]))
  const hasAsin = (colour) => asinColours.has(colour)
  const remove = []
  for (const colour of colours) {
    if (hasAsin(colour)) continue
    const candidates = colours.filter((other) => other !== colour && hasAsin(other) && related(colour, other))
    if (!candidates.length) continue
    const keep = candidates.sort((a, b) => b.length - a.length)[0]
    remove.push({ from: colour, to: keep })
  }
  if (!remove.length) continue
  const images = { ...(product.variant_images?.Colour || {}) }
  const nextColours = colours.filter((colour) => !remove.some((entry) => entry.from === colour))
  for (const entry of remove) {
    if (!images[entry.to] && images[entry.from]) images[entry.to] = images[entry.from]
    delete images[entry.from]
  }
  specs[colourKey] = nextColours
  plans.push({ id: product.id, sku: product.sku, brand: product.brand_id, specs, images, remove })
}

console.log('products to clean:', plans.length, '| duplicate colours:', plans.reduce((n, p) => n + p.remove.length, 0))
for (const plan of plans.slice(0, 12)) {
  console.log(`${plan.brand}/${plan.sku}: ${plan.remove.map((entry) => `${entry.from} → ${entry.to}`).join('、')}`)
}

if (!APPLY) {
  console.log('dry-run：加 --apply 才写库')
  process.exit(0)
}

mkdirSync('backups', { recursive: true })
writeFileSync(
  'backups/pre-merge-duplicate-colours.json',
  JSON.stringify(
    plans.map((plan) => {
      const original = products.find((p) => p.id === plan.id)
      return { id: plan.id, sku: plan.sku, specs: original?.specs, variant_images: original?.variant_images }
    }),
    null,
    1,
  ),
  'utf8',
)

for (const plan of plans) {
  const variantImages = Object.keys(plan.images).length ? { Colour: plan.images } : {}
  const { error } = await supabase
    .from('products')
    .update({ specs: plan.specs, variant_images: variantImages })
    .eq('id', plan.id)
  if (error) throw new Error(plan.sku + ': ' + error.message)
}
console.log('applied:', plans.length)
