#!/usr/bin/env node
/**
 * 品牌商品库导入（服务端）
 * ═════════════════════════
 *   npm run import:brand -- --brand=ctg --file="D:/Desktop/商品库/Coutgo商品库.xlsx"          # 预演
 *   npm run import:brand -- --brand=ctg --file="..." --apply                                  # 真写
 *
 * 复用浏览器导入器的同一套 planImport（列识别/ASIN 校验/去重/冲突），
 * 只是把结果直接写进 Supabase：
 *   · products：id / sort_order / brand_id 全部按 plan 生成
 *   · asins：sku → { "颜色|尺码": ASIN }
 *
 * 默认只打印计划；加 --apply 才写库。
 */

import XLSX from 'xlsx'
import { planImport } from '../src/utils/bulkImport.js'
import { productToRow } from '../src/store/mapping.js'
import { loadEnv, printTarget, readArgs, connectAdmin, out, die } from './cli-common.mjs'
import { CHINESE_COLOURS } from '../src/data/colourMap.js'

const args = readArgs()
const brand = String(args.get('brand', '')).trim().toLowerCase()
const file = String(args.get('file', '')).trim()
const apply = args.has('apply')

if (!brand) die('缺少 --brand=ctg')
if (!file) die('缺少 --file="…xlsx"')

const envPath = loadEnv(args.get('env', ''))

const { supabase } = await connectAdmin()

const wb = XLSX.readFile(file)
const sheetName = args.get('sheet', wb.SheetNames[0])
const grid = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false, defval: '' })
out(`表格：${sheetName}，${grid.length} 行`)

const { data: products, error } = await supabase.from('products').select('*')
if (error) die(`读商品失败：${error.message}`)

const { data: brands } = await supabase.from('brands').select('id, name')
const brandRow = (brands || []).find((row) => row.id === brand)
printTarget(envPath, brandRow ? { name: brandRow.name, slug: brandRow.id } : { name: brand, slug: brand })
const knownBrands = (brands || []).map((row) => row.id)
if (!knownBrands.includes(brand)) die(`brands 表里没有 ${brand}`)

const plan = planImport({
  grid,
  dbProducts: products,
  hideNew: true,
  brandId: brand,
  brandLocked: true,
  knownBrands,
  placeAtTop: args.has('top'),
  appendNewSpecs: true,
  brand: (brands || []).find((row) => row.id === brand)?.name || '',
})

/* 颜色词库：数据库里的对照优先，代码里的内置映射兜底。 */
const colourMap = new Map(Object.entries(CHINESE_COLOURS))
{
  const { data: terms } = await supabase.from('colour_terms').select('zh, en')
  for (const row of terms || []) {
    const zh = String(row.zh || '').trim()
    const en = String(row.en || '').trim()
    if (zh && en) colourMap.set(zh, en)
  }
}
const hasChinese = (value) => /[\u4e00-\u9fa5]/.test(String(value || ''))
const translateColour = (value) => {
  const raw = String(value ?? '').trim()
  if (!raw || !hasChinese(raw)) return raw
  return colourMap.get(raw) || raw
}

/* 源表是中文色名时，specs / 颜色图 / ASIN key 一起转英文（--no-translate 可关）。 */
if (!args.has('no-translate')) {
  const translateSpecs = (specs) => {
    const next = { ...(specs || {}) }
    for (const key of ['Colour', 'Color']) {
      if (Array.isArray(next[key])) next[key] = next[key].map(translateColour)
    }
    return next
  }

  for (const row of plan.create) {
    row.specs = translateSpecs(row.specs)
    const images = row.variantImages?.Colour || row.variantImages?.Color
    if (images && typeof images === 'object') {
      const translated = {}
      for (const [colour, url] of Object.entries(images)) translated[translateColour(colour)] = url
      row.variantImages = {
        ...row.variantImages,
        ...(row.variantImages?.Colour ? { Colour: translated } : { Color: translated }),
      }
    }
  }

  for (const entry of plan.asinWrites) {
    const next = {}
    for (const [key, value] of Object.entries(entry.variants || {})) {
      const [colour, ...rest] = String(key).split('|')
      next[`${translateColour(colour)}|${rest.join('|')}`] = value
    }
    entry.variants = next
  }
}

out('\n导入计划：')
out(`  全新货号 ${plan.create.length} · 已有货号 ${plan.update.length}`)
out(`  待写入 ASIN ${plan.asinWrites.length} 个货号`)
out(`  格式错误 ${plan.summary.errorRows} · 缺 ASIN ${plan.summary.missingAsinRows} · ASIN 非法 ${plan.summary.invalidAsinRows}`)
out(`  品牌冲突 ${plan.brandConflicts.length} · 未知品牌 ${plan.unknownBrands.length}`)

if (!plan.create.length && !plan.asinWrites.length) {
  out('\n没有需要写入的行。')
  process.exit(0)
}

if (!apply) {
  out('\n预演结束。确认后加 --apply 真正写入。')
  process.exit(0)
}

/* ── 分类：复合外键要求 (brand_id, name) 先存在 ──────────── */
const categoryNames = [...new Set(plan.create.map((row) => String(row.category || 'Uncategorised')))]
const { error: catError } = await supabase
  .from('categories')
  .upsert(
    categoryNames.map((name) => ({ brand_id: brand, name, sort_order: 0, group_name: '' })),
    { onConflict: 'brand_id,name', ignoreDuplicates: true },
  )
if (catError) die(`分类准备失败：${catError.message}`)
out(`  分类就绪：${categoryNames.join('、')}`)

/* ── products：分批插入 ───────────────────────────────────── */
const rows = plan.create.map((row) => ({
  id: row.id,
  ...productToRow(row),
  sort_order: row.sort_order,
}))

let inserted = 0
const CHUNK = 100
for (let i = 0; i < rows.length; i += CHUNK) {
  const batch = rows.slice(i, i + CHUNK)
  const { error: insertError } = await supabase.from('products').insert(batch)
  if (insertError) die(`商品写入失败（第 ${i + 1} 条起）：${insertError.message}`)
  inserted += batch.length
  out(`  商品已写入 ${inserted}/${rows.length}`)
}

/* ── 已有货号：把新增的颜色/尺码合并进规格（只动本品牌的商品） ── */
let specsUpdated = 0
for (const entry of plan.update) {
  if (String(entry.product.brand_id || '') !== brand) continue
  const { error: specError } = await supabase
    .from('products')
    .update({ specs: entry.specs })
    .eq('id', entry.product.id)
  if (specError) die(`${entry.product.sku} 规格更新失败：${specError.message}`)
  specsUpdated += 1
}
if (specsUpdated) out(`  已合并规格：${specsUpdated} 个货号`)

/* 翻译后仍有中文颜色：先补词库再导入，避免半中半英。 */
const leftover = new Set()
for (const row of plan.create) {
  for (const value of row.specs?.Colour || []) {
    if (hasChinese(value)) leftover.add(value)
  }
}
if (leftover.size) {
  die(`还有中文颜色没有对照：${[...leftover].join('、')}\n先在后台导入时手动翻译，或插入 colour_terms 后再跑。`)
}

/* ── asins：按货号 upsert ────────────────────────────────── */
/* 只写「本次真的属于这个品牌」的货号：表格里撞到别的品牌时，plan 会把它们
 * 当作已有货号合并，但 ASIN 表是按货号全局唯一的 —— 盲目 upsert 会把别人
 * 的变体表整份覆盖掉。 */
const { data: brandBySku } = await supabase.from('products').select('sku, brand_id')
const ownSkus = new Set(
  (brandBySku || []).filter((row) => row.brand_id === brand).map((row) => String(row.sku || '').trim()),
)
for (const entry of plan.create) ownSkus.add(String(entry.sku).trim())

let asinRows = 0
const writes = plan.asinWrites
  .map((entry) => ({ sku: String(entry.sku).trim(), variants: entry.variants || {} }))
  .filter((entry) => entry.sku && Object.keys(entry.variants).length && ownSkus.has(entry.sku))

for (let i = 0; i < writes.length; i += CHUNK) {
  const batch = writes.slice(i, i + CHUNK)
  const { error: asinError } = await supabase.from('asins').upsert(batch, { onConflict: 'sku' })
  if (asinError) die(`ASIN 写入失败（第 ${i + 1} 个货号起）：${asinError.message}`)
  asinRows += batch.length
  out(`  ASIN 已写入 ${asinRows}/${writes.length} 个货号`)
}

const { count } = await supabase
  .from('products')
  .select('id', { count: 'exact', head: true })
  .eq('brand_id', brand)

out(`\n✓ 完成：新增商品 ${inserted}，ASIN 货号 ${asinRows}。该品牌当前共 ${count ?? '?'} 件商品。`)
