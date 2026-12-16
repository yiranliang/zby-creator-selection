import XLSX from 'xlsx'
import { loadEnv, connectAdmin } from './cli-common.mjs'

loadEnv()
const { supabase } = await connectAdmin()

const products = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase
    .from('products')
    .select('id, sku, brand_id, image, variant_images')
    .range(from, from + 499)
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

const productSkus = new Set(products.map((p) => String(p.sku || '').trim()).filter(Boolean))

/* 1. 同商品不同颜色共用同一图片 */
const colourDup = []
for (const p of products) {
  const map = p.variant_images?.Colour || {}
  const seen = new Map()
  for (const [colour, raw] of Object.entries(map)) {
    const url = String(raw || '').trim()
    if (!url) continue
    if (!seen.has(url)) seen.set(url, [])
    seen.get(url).push(colour)
  }
  const groups = [...seen].filter(([, colours]) => colours.length > 1)
  if (groups.length) colourDup.push({ sku: p.sku, brand: p.brand_id, groups })
}

/* 2. 主图被不同货号共用（排除占位图） */
const imageOwners = new Map()
for (const p of products) {
  const url = String(p.image || '').trim()
  if (!url || /placeholder/i.test(url)) continue
  if (!imageOwners.has(url)) imageOwners.set(url, [])
  imageOwners.get(url).push(`${p.brand_id}/${p.sku}`)
}
const sharedMain = [...imageOwners].filter(([, owners]) => owners.length > 1)

/* 3. 同货号内 ASIN 重复 */
const dupAsinProducts = []
const emptyVariantAsins = []
for (const row of asins) {
  if (!productSkus.has(String(row.sku))) continue
  const seen = new Map()
  let blanks = 0
  for (const [key, raw] of Object.entries(row.variants || {})) {
    const asin = String(raw || '').trim()
    if (!asin) {
      blanks += 1
      continue
    }
    if (!seen.has(asin)) seen.set(asin, [])
    seen.get(asin).push(key)
  }
  const dupes = [...seen].filter(([, keys]) => keys.length > 1)
  if (dupes.length) dupAsinProducts.push({ sku: row.sku, dupes })
  if (blanks) emptyVariantAsins.push({ sku: row.sku, blanks })
}

/* 4. 同一 ASIN 出现在不同货号 */
const asinOwners = new Map()
for (const row of asins) {
  if (!productSkus.has(String(row.sku))) continue
  for (const raw of Object.values(row.variants || {})) {
    const asin = String(raw || '').trim()
    if (!asin) continue
    if (!asinOwners.has(asin)) asinOwners.set(asin, new Set())
    asinOwners.get(asin).add(String(row.sku))
  }
}
const crossProductAsins = [...asinOwners].filter(([, skus]) => skus.size > 1)

/* 5. 检查主图/颜色图 URL 是否在相邻商品/颜色重复（可能的纵向填充） */
const sorted = [...products].sort((a, b) => String(a.id).localeCompare(String(b.id)))
const consecutiveSameImage = []
for (let i = 1; i < sorted.length; i += 1) {
  const prev = sorted[i - 1]
  const cur = sorted[i]
  if (
    String(prev.image || '').trim() &&
    String(prev.image).trim() === String(cur.image || '').trim() &&
    !/placeholder/i.test(String(cur.image))
  ) {
    consecutiveSameImage.push(`${prev.sku} → ${cur.sku}`)
  }
}

console.log('products:', products.length, '| asin rows:', asins.length)
console.log('A. 同商品多颜色共用图片:', colourDup.length)
console.log('B. 主图被多个货号共用（组）:', sharedMain.length)
console.log('C. 同货号内重复 ASIN 的商品:', dupAsinProducts.length)
console.log('D. 有空白变体 ASIN 的商品:', emptyVariantAsins.length)
console.log('E. 同一 ASIN 跨货号（个）:', crossProductAsins.length)
console.log('F. 相邻商品主图完全相同:', consecutiveSameImage.length)

console.log('\nA samples:')
console.log(colourDup.slice(0, 8).map((p) => `${p.brand}/${p.sku}: ${p.groups.map(([, c]) => c.join('+')).join(' | ')}`).join('\n'))
console.log('\nB samples:')
console.log(sharedMain.slice(0, 8).map(([, owners]) => owners.join(' + ')).join('\n'))
console.log('\nC samples:')
console.log(dupAsinProducts.slice(0, 8).map((p) => `${p.sku}: ${p.dupes.slice(0, 3).map(([a, k]) => `${a}×${k.length}`).join(', ')}`).join('\n'))
const report = {
  '多颜色同图': [['货号', '颜色组合'], ...colourDup.map((p) => [p.sku, p.groups.map(([, c]) => c.join(' + ')).join(' | ')])],
  '主图跨货号': [['货号'], ...sharedMain.map(([, owners]) => [owners.join(' + ')])],
  '同货号重复ASIN': [['货号', 'ASIN', '变体'], ...dupAsinProducts.flatMap((p) => p.dupes.map(([asin, keys]) => [p.sku, asin, keys.join(' / ')]))],
  'ASIN跨货号': [['ASIN', '货号'], ...crossProductAsins.map(([asin, skus]) => [asin, [...skus].join(', ')])],
  '相邻主图相同': [['相邻货号'], ...consecutiveSameImage.map((s) => [s])],
}
const wb = { SheetNames: Object.keys(report), Sheets: {} }
for (const [name, rows] of Object.entries(report)) wb.Sheets[name] = XLSX.utils.aoa_to_sheet(rows)
XLSX.writeFile(wb, 'D:/Desktop/全商品库空值填充检查.xlsx')
console.log('report written')

console.log('\nE samples:')
console.log(crossProductAsins.slice(0, 5).map(([a, s]) => `${a}: ${[...s].join(', ')}`).join('\n'))
