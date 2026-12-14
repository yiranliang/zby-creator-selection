import { readFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

loadEnv()
const { supabase } = await connectAdmin()
const backup = JSON.parse(readFileSync('backups/pre-clear-categories.json', 'utf8'))

const groups = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('category_groups').select('brand_id, name').range(from, from + 499)
  if (error) throw new Error(error.message)
  groups.push(...(data || []))
  if (!data || data.length < 500) break
}
const categories = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase.from('categories').select('brand_id, name, group_name').range(from, from + 499)
  if (error) throw new Error(error.message)
  categories.push(...(data || []))
  if (!data || data.length < 500) break
}

const groupNames = new Map() // brand|lower -> canonical
for (const g of groups) {
  const key = `${g.brand_id}||${String(g.name).trim().toLowerCase()}`
  groupNames.set(key, String(g.name).trim())
}
const fromCategory = new Map() // brand|lower category -> group
for (const c of categories) {
  const name = String(c.name || '').trim().toLowerCase()
  if (!name) continue
  const own = String(c.group_name || '').trim()
  if (own) fromCategory.set(`${c.brand_id}||${name}`, own)
  const byName = groupNames.get(`${c.brand_id}||${name}`)
  if (byName) fromCategory.set(`${c.brand_id}||${name}`, byName)
}

const byGroup = {}
const updates = []
for (const row of backup) {
  const cat = String(row.category || '').trim().toLowerCase()
  if (!cat || cat === 'uncategorised') continue
  const group =
    fromCategory.get(`${row.brand}||${cat}`) ||
    groupNames.get(`${row.brand}||${cat}`) ||
    ''
  if (!group) continue
  updates.push({ id: row.id, group })
  byGroup[group] = (byGroup[group] || 0) + 1
}

console.log('assigned:', updates.length, JSON.stringify(byGroup))
const chunks = new Map()
for (const u of updates) {
  if (!chunks.has(u.group)) chunks.set(u.group, [])
  chunks.get(u.group).push(u.id)
}
for (const [group, ids] of chunks) {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from('products').update({ group_name: group }).in('id', ids.slice(i, i + 200))
    if (error) throw new Error(error.message)
  }
}
console.log('done')
