import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

const APPLY = process.argv.includes('--apply')
loadEnv()
const { supabase } = await connectAdmin()

const products = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('products').select('id, sku, brand_id, category, group_name').range(from, from + 499)
  if (error) throw new Error(error.message)
  products.push(...(data || []))
  if (!data || data.length < 500) break
}
const categories = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('categories').select('brand_id, name, group_name').range(from, from + 499)
  if (error) throw new Error(error.message)
  categories.push(...(data || []))
  if (!data || data.length < 500) break
}
const groups = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('category_groups').select('brand_id, name').range(from, from + 499)
  if (error) throw new Error(error.message)
  groups.push(...(data || []))
  if (!data || data.length < 500) break
}
const { data: memberships } = await supabase.from('product_categories').select('product_id, category')

const canon = new Map()
for (const g of groups) {
  const key = String(g.name || '').trim().toLowerCase()
  if (key && !canon.has(key)) canon.set(key, String(g.name).trim())
}
const canonical = (value) => {
  const raw = String(value || '').trim()
  if (!raw) return ''
  return canon.get(raw.toLowerCase()) || raw
}

const groupOf = new Map()
for (const row of categories) {
  if (!row.group_name) continue
  const value = canonical(row.group_name)
  groupOf.set(`${row.brand_id}||${String(row.name).trim().toLowerCase()}`, value)
  groupOf.set(`*||${String(row.name).trim().toLowerCase()}`, value)
}
const extra = new Map()
for (const row of memberships || []) {
  if (!extra.has(row.product_id)) extra.set(row.product_id, [])
  extra.get(row.product_id).push(row.category)
}

const plans = []
const unmatched = []
for (const p of products) {
  const cat = String(p.category || '').trim().toLowerCase()
  const own = groupOf.get(`${p.brand_id}||${cat}`) || groupOf.get(`*||${cat}`)
  const fromExtra = (extra.get(p.id) || []).map((name) => groupOf.get(`${p.brand_id}||${String(name).toLowerCase()}`) || groupOf.get(`*||${String(name).toLowerCase()}`)).find(Boolean)
  const group = own || fromExtra || canonical(p.group_name)
  if (!group) unmatched.push(p)
  plans.push({ id: p.id, sku: p.sku, brand: p.brand_id, category: p.category, from: p.group_name, group: group || '' })
}

const byGroup = {}
for (const p of plans) byGroup[p.group || '(未分组)'] = (byGroup[p.group || '(未分组)'] || 0) + 1
console.log('products:', plans.length, '| unmatched:', unmatched.length)
console.log('by group:', JSON.stringify(byGroup))
console.log('unmatched samples:', unmatched.slice(0, 8).map((p) => `${p.brand}/${p.sku}:${p.category}`).join(' | '))

if (!APPLY) {
  console.log('dry-run：加 --apply 才写库')
  process.exit(0)
}

mkdirSync('backups', { recursive: true })
writeFileSync('backups/pre-clear-categories.json', JSON.stringify(plans, null, 1), 'utf8')

const chunks = new Map()
for (const p of plans) {
  if (!chunks.has(p.group)) chunks.set(p.group, [])
  chunks.get(p.group).push(p.id)
}
for (const [group, ids] of chunks) {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from('products').update({ group_name: group }).in('id', ids.slice(i, i + 200))
    if (error) throw new Error(error.message)
  }
}
const { error: clearCategory } = await supabase.from('products').update({ category: '' }).not('id', 'is', null)
if (clearCategory) throw new Error(clearCategory.message)
const { error: clearMemberships } = await supabase.from('product_categories').delete().not('product_id', 'is', null)
if (clearMemberships) throw new Error(clearMemberships.message)
console.log('applied: group written, category cleared, memberships cleared')
