import XLSX from 'xlsx'
import { parseSheetGrid } from '../src/utils/bulkImport.js'
import { cleanProductName } from '../src/utils/importTitle.js'
import { loadEnv, connectAdmin, out, die } from './cli-common.mjs'
import { CHINESE_COLOURS } from '../src/data/colourMap.js'

const APPLY = process.argv.includes('--apply')
const FILE = process.env.FILE || 'D:/Download/CCB.xlsx'
const BRAND = 'ccb'
const BRAND_NAME = 'Cicy Bell'

loadEnv()
const { supabase } = await connectAdmin()

const { data: terms } = await supabase.from('colour_terms').select('zh, en')
const colourMap = new Map(Object.entries(CHINESE_COLOURS))
for (const row of terms || []) colourMap.set(String(row.zh).trim(), String(row.en).trim())
const translate = (value) => {
  const raw = String(value ?? '').trim()
  return colourMap.get(raw) || raw
}

const wb = XLSX.readFile(FILE)
const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' })
const records = parseSheetGrid(grid).records

/* sku → 颜色顺序 / 每色第一张图 / 第一条非空标题 */
const bySku = new Map()
for (const record of records) {
  const sku = String(record.sku || '').trim()
  if (!sku) continue
  const entry = bySku.get(sku) || { colours: [], images: {}, title: '' }
  const colour = translate(record.colour)
  if (colour && !entry.colours.includes(colour)) entry.colours.push(colour)
  if (colour && record.image && !entry.images[colour]) entry.images[colour] = record.image
  if (!entry.title && record.title) entry.title = record.title
  bySku.set(sku, entry)
}

const { data: products } = await supabase
  .from('products')
  .select('id, sku, name, image, variant_images, specs')
  .eq('brand_id', BRAND)

const plan = []
for (const product of products || []) {
  const entry = bySku.get(String(product.sku))
  if (!entry) continue

  /* 表格颜色可能是中文或与库里的英文写法不同：优先按翻译后的名字匹配，
   * 对不上再按顺序配对该商品剩余的规格颜色，避免写出 specs 里不存在的 key。 */
  const dbColours = (product.specs?.Colour || []).map(String)
  const sheetColours = [...entry.colours]
  const used = new Set()
  const keyFor = new Map()
  for (const colour of sheetColours) {
    if (dbColours.includes(colour) && !used.has(colour)) {
      keyFor.set(colour, colour)
      used.add(colour)
    }
  }
  for (const colour of sheetColours) {
    if (keyFor.has(colour)) continue
    const next = dbColours.find((name) => !used.has(name))
    if (next) {
      keyFor.set(colour, next)
      used.add(next)
    }
  }
  const imagesByDbColour = {}
  for (const [colour, url] of Object.entries(entry.images)) {
    const key = keyFor.get(colour)
    if (key) imagesByDbColour[key] = url
  }
  const variantImages = Object.keys(imagesByDbColour).length ? { Colour: imagesByDbColour } : {}
  const firstImage = Object.values(imagesByDbColour)[0] || Object.values(entry.images)[0] || product.image
  const cleaned = cleanProductName(entry.title || product.sku, {
    colours: entry.colours,
    sizes: (product.specs?.Size || []).map(String),
    brand: BRAND_NAME,
  })
  const name = cleaned.name || product.sku

  const imageChanged = String(product.image || '') !== String(firstImage || '')
  const nameChanged = String(product.name || '') !== name
  const sameSet = (a, b) => {
    const keysA = Object.keys(a || {}).sort()
    const keysB = Object.keys(b || {}).sort()
    return keysA.length === keysB.length && keysA.every((key, i) => key === keysB[i] && a[key] === b[key])
  }
  const viChanged = !sameSet(product.variant_images?.Colour || {}, variantImages.Colour || {})
  if (!imageChanged && !nameChanged && !viChanged) continue
  plan.push({ id: product.id, sku: product.sku, imageChanged, nameChanged, viChanged, image: firstImage, name, variantImages, oldName: product.name })
}

out(`表格 SKU ${bySku.size}，库存商品 ${(products || []).length}，需要修改 ${plan.length}`)
for (const row of plan.slice(0, 8)) {
  out(`${row.sku} 图:${row.imageChanged ? '改' : '-'} 名:${row.nameChanged ? '改' : '-'} 色图:${row.viChanged ? '改' : '-'} ${row.nameChanged ? `「${row.oldName}」→「${row.name}」` : ''}`)
}

if (!APPLY) {
  out('dry-run：加 --apply 才会写库')
  process.exit(0)
}

let done = 0
for (let i = 0; i < plan.length; i += 50) {
  const chunk = plan.slice(i, i + 50)
  for (const row of chunk) {
    const { error } = await supabase
      .from('products')
      .update({ image: row.image, name: row.name, variant_images: row.variantImages })
      .eq('id', row.id)
    if (error) die(`${row.sku}: ${error.message}`)
    done += 1
  }
  out(`已写 ${done}/${plan.length}`)
}
out(`完成：更新 ${done} 个商品`)
