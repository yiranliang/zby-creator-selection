import { mkdirSync, writeFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

loadEnv()
const { supabase } = await connectAdmin()

const tables = {}
for (const [name, columns] of [
  ['categories', 'brand_id, name, group_name'],
  ['category_groups', 'brand_id, name, sort_order'],
  ['products', 'id, sku, brand_id, category, group_name'],
  ['product_categories', 'product_id, category'],
]) {
  const rows = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from(name).select(columns).range(from, from + 499)
    if (error) throw new Error(`${name}: ${error.message}`)
    rows.push(...(data || []))
    if (!data || data.length < 500) break
  }
  tables[name] = rows
}

mkdirSync('backups', { recursive: true })
writeFileSync('backups/pre-taxonomy-reset.json', JSON.stringify(tables, null, 1), 'utf8')

const { error: productError } = await supabase
  .from('products')
  .update({ group_name: '', category: 'Uncategorised' })
  .not('id', 'is', null)
if (productError) throw new Error(productError.message)

const { error: membershipError } = await supabase
  .from('product_categories')
  .delete()
  .not('product_id', 'is', null)
if (membershipError) throw new Error(membershipError.message)

const { error: groupError } = await supabase
  .from('category_groups')
  .delete()
  .not('name', 'is', null)
if (groupError) throw new Error(groupError.message)

const { error: categoryError } = await supabase
  .from('categories')
  .delete()
  .neq('name', 'Uncategorised')
if (categoryError) throw new Error(categoryError.message)

console.log('cleared taxonomy', {
  categories: tables.categories.length,
  groups: tables.category_groups.length,
  products: tables.products.length,
})
