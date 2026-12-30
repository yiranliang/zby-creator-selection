/**
 * Seed one real selection batch into selection_batches for CRM testing.
 *
 * Usage (after supabase/43-selection-batches.sql has been run):
 *   node scripts/seed-selection-batch.mjs --username=chenxi01 --kol-id=123
 *   node scripts/seed-selection-batch.mjs --username=crm-test --skus=C8P484,C8P331 --dry-run
 *
 * It loads real products/ASINs/images from the live catalogue, generates a real
 * v8 selection code and stores the same snapshot the storefront would submit.
 */

import { loadEnv, connectAdmin } from './cli-common.mjs'
import { rowToProduct } from '../src/store/mapping.js'
import { __setCatalogueForTests } from '../src/store/productStore.js'
import { generateCodeFromLines } from '../src/utils/code.js'

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const match = arg.match(/^--([^=]+)=(.*)$/)
    return match ? [match[1], match[2]] : [arg.replace(/^--/, ''), true]
  }),
)

const username = String(args.username || '').trim().replace(/^@+/, '').toLowerCase()
if (!username) {
  console.error('Missing --username=<creator username>')
  process.exit(1)
}
const kolId = String(args['kol-id'] || '').trim()
const dryRun = args['dry-run'] === true

loadEnv()
const { supabase } = await connectAdmin()

const { data: brandRows, error: brandError } = await supabase.from('brands').select('id, name')
if (brandError) throw new Error(brandError.message)
const brandNameById = new Map((brandRows || []).map((row) => [String(row.id), String(row.name || '')]))

const { data: productRows, error: productError } = await supabase.from('products').select('*').order('sort_order')
if (productError) throw new Error(productError.message)
const products = (productRows || []).map((row) => rowToProduct(row))

let chosen = []
if (args.skus) {
  const skus = String(args.skus)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  chosen = skus.map((sku) => products.find((product) => product.sku === sku)).filter(Boolean)
} else {
  chosen = products
    .filter((product) => {
      const colours = product.specs?.Colour || product.specs?.Color || []
      const sizes = product.specs?.Size || []
      return (
        product.hidden !== true &&
        colours.length > 0 &&
        sizes.length > 0 &&
        /^https?:\/\//i.test(String(product.image || ''))
      )
    })
    .slice(0, 3)
}
if (!chosen.length) throw new Error('No matching products to seed')

const { data: asinRows, error: asinError } = await supabase
  .from('asins')
  .select('sku, variants')
  .in('sku', chosen.map((product) => product.sku).filter(Boolean))
if (asinError) throw new Error(asinError.message)
const asinBySku = new Map((asinRows || []).map((row) => [String(row.sku), row.variants || {}]))

const lines = chosen.map((product, index) => {
  const colourAxis = Object.keys(product.specs || {}).find((type) => /^(colour|color)$/i.test(type)) || 'Colour'
  const sizeAxis = Object.keys(product.specs || {}).find((type) => /^size$/i.test(type)) || 'Size'
  return {
    productId: product.id,
    qty: index === 0 ? 2 : 1,
    specs: {
      [colourAxis]: product.specs[colourAxis][0],
      [sizeAxis]: product.specs[sizeAxis][0],
    },
  }
})

__setCatalogueForTests(products)
const { code, payload } = generateCodeFromLines(username, lines)
const createdAt = new Date(payload.ts).toISOString()
const selectionDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date(createdAt))

function cleanImage(url) {
  const value = String(url || '').trim()
  if (!value || /placeholder/i.test(value) || value.startsWith('./')) return ''
  return /^https?:\/\//i.test(value) ? value : ''
}

const items = lines.map((line) => {
  const product = products.find((entry) => entry.id === line.productId)
  const [type, value] = Object.entries(line.specs).find(([key]) => /^(colour|color)$/i.test(key)) || []
  const variantImage = cleanImage(product.variantImages?.[type]?.[value])
  const mainImage = cleanImage(product.image)
  const images = [...new Set([variantImage, mainImage].filter(Boolean))]
  const [colour, size] = [line.specs?.Colour ?? line.specs?.Color ?? '', line.specs?.Size ?? '']
  const variants = asinBySku.get(String(product.sku)) || {}
  const asin =
    String(variants[`${colour}|${size}`] || '').trim() ||
    String(
      Object.entries(variants).find(([key]) => key.toLowerCase() === `${colour}|${size}`.toLowerCase())?.[1] || '',
    ).trim()
  return {
    productId: String(product.id),
    sku: String(product.sku || ''),
    name: String(product.name || ''),
    brand: brandNameById.get(String(product.brandId)) || String(product.brandId || ''),
    quantity: line.qty,
    images,
    thumbnail: images[0] || '',
    productUrl: asin ? `https://www.amazon.com/dp/${asin}` : '',
    specs: line.specs,
  }
})

const batch = {
  code,
  username,
  kol_id: kolId || null,
  brand_id: lines.length && chosen.every((p) => p.brandId === chosen[0].brandId) ? chosen[0].brandId : null,
  selection_date: selectionDate,
  created_at: createdAt,
  updated_at: createdAt,
  items_total: items.length,
  items,
}

if (dryRun) {
  console.log(JSON.stringify(batch, null, 2))
  process.exit(0)
}

const { error } = await supabase.from('selection_batches').insert(batch)
if (error) throw new Error(error.message)
console.log('seeded:', code, 'for', username, 'date', selectionDate, 'items', items.length)
