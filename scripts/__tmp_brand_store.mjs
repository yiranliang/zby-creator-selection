import { readFileSync, writeFileSync } from 'node:fs'

const path = 'src/store/productStore.js'
let text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const edits = []

/* 1. 可选列清单 + 可用性状态 */
edits.push([
  "  'category_pins',",
  "  'category_pins',\n  'brand_id',",
])
edits.push([
  `let pinsColumnAvailable = false
let pinsColumnStatus = 'unknown'`,
  `let pinsColumnAvailable = false
let pinsColumnStatus = 'unknown'
/* 24-brands.sql：商品所属品牌。缺列时写入会被剥掉，功能降级为"全部 sdms"。 */
let brandColumnAvailable = false
let brandColumnStatus = 'unknown'`,
])
edits.push([
  `      pinsColumnAvailable = columns.includes('category_pins')
      pinsColumnStatus = pinsColumnAvailable ? 'ok' : 'missing'`,
  `      pinsColumnAvailable = columns.includes('category_pins')
      pinsColumnStatus = pinsColumnAvailable ? 'ok' : 'missing'
      brandColumnAvailable = columns.includes('brand_id')
      brandColumnStatus = brandColumnAvailable ? 'ok' : 'missing'`,
])

/* 2. 写入时缺列则剥掉 */
edits.push([
  '  if (!badgeColumnAvailable) delete row.badge_color',
  `  if (!badgeColumnAvailable) delete row.badge_color
  if (!brandColumnAvailable) delete row.brand_id`,
])

let applied = 0
for (const [from, to] of edits) {
  if (!text.includes(from)) {
    console.log('MISS:', from.split('\n')[0].slice(0, 70))
    continue
  }
  text = text.replace(from, to)
  applied += 1
}

/* 3. 目录查询按品牌过滤 */
const queryFrom = `function queryProducts(columns) {
  return requireClient()
    .from('products')
    .select(columns)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
}`

const queryTo = `function queryProducts(columns, brands) {
  let query = requireClient()
    .from('products')
    .select(columns)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })

  /* 多品牌：只拉当前视图中出现的品牌。空数组 = 全品牌（不带 where）。 */
  const ids = Array.isArray(brands) ? brands.filter(Boolean) : []
  if (ids.length) query = query.in('brand_id', ids)
  return query
}`

if (!text.includes(queryFrom)) {
  console.log('MISS: queryProducts')
} else {
  text = text.replace(queryFrom, queryTo)
  applied += 1
}

/* 4. fetchCatalogueRows / loadProducts 透传 brands */
edits.push([
  'async function fetchCatalogueRows({ light = false } = {}) {',
  'async function fetchCatalogueRows({ light = false, brands } = {}) {',
])
edits.push([
  '    const { data, error } = await queryProducts(columns)',
  '    const { data, error } = await queryProducts(columns, brands)',
])

for (const [from, to] of edits.slice(4)) {
  if (!text.includes(from)) {
    console.log('MISS:', from.split('\n')[0].slice(0, 70))
    continue
  }
  text = text.replace(from, to)
  applied += 1
}

writeFileSync(path, text, 'utf8')
console.log(`productStore edits: ${applied}`)
