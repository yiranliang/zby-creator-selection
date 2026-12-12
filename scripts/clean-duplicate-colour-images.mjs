import { mkdirSync, writeFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

const APPLY = process.argv.includes('--apply')
loadEnv()
const { supabase } = await connectAdmin()

const rows = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase
    .from('products')
    .select('id, sku, brand_id, specs, image, variant_images')
    .range(from, from + 499)
  if (error) throw new Error(error.message)
  rows.push(...(data || []))
  if (!data || data.length < 500) break
}

const plans = []
for (const p of rows) {
  const images = p.variant_images?.Colour || {}
  const firstByUrl = new Map()
  const drop = []
  for (const [colour, url] of Object.entries(images)) {
    const value = String(url || '').trim()
    if (!value) continue
    if (!firstByUrl.has(value)) firstByUrl.set(value, colour)
    else drop.push(colour)
  }
  if (!drop.length) continue
  const next = { ...images }
  for (const colour of drop) delete next[colour]
  plans.push({ id: p.id, sku: p.sku, brand: p.brand_id, drop, image: p.image, old: images, next })
}

console.log('products to clean:', plans.length, '| colours to drop:', plans.reduce((n, p) => n + p.drop.length, 0))
for (const p of plans.slice(0, 10)) console.log(`${p.brand}/${p.sku}: 删除 ${p.drop.join('、')}`)

if (!APPLY) {
  console.log('dry-run：加 --apply 才写库')
  process.exit(0)
}

mkdirSync('backups', { recursive: true })
writeFileSync('backups/dup-colour-images-before.json', JSON.stringify(plans, null, 1), 'utf8')

let done = 0
for (const p of plans) {
  const variantImages = Object.keys(p.next).length ? { Colour: p.next } : {}
  const { error } = await supabase
    .from('products')
    .update({ variant_images: variantImages })
    .eq('id', p.id)
  if (error) {
    console.log(`${p.sku}: ${error.message}`)
    continue
  }
  done += 1
  if (done % 20 === 0) console.log(`已写 ${done}/${plans.length}`)
}
console.log('cleaned products:', done)
