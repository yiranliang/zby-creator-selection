import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

const APPLY = process.argv.includes('--apply')
loadEnv()
const { supabase } = await connectAdmin()
const { data: groups, error: groupError } = await supabase.from('category_groups').select('brand_id,name')
if (groupError) throw new Error(groupError.message)

const products = []
for (let from = 0; ; from += 500) {
  const { data, error } = await supabase
    .from('products')
    .select('id,sku,brand_id,group_name')
    .not('group_name', 'is', null)
    .range(from, from + 499)
  if (error) throw new Error(error.message)
  products.push(...(data || []))
  if (!data || data.length < 500) break
}
const known = new Set((groups || []).map((row) => `${row.brand_id}|${String(row.name).trim().toLowerCase()}`))
const orphans = products.filter(
  (product) =>
    product.group_name &&
    !known.has(`${product.brand_id}|${String(product.group_name).trim().toLowerCase()}`),
)

console.log('orphan products:', orphans.length)
for (const product of orphans) {
  console.log(`${product.brand_id}/${product.sku}: ${product.group_name} → 未分类`)
}
if (!APPLY) {
  console.log('dry-run：加 --apply 才写库')
  process.exit(0)
}

mkdirSync('backups', { recursive: true })
writeFileSync(
  'backups/pre-clear-orphan-groups.json',
  JSON.stringify(
    orphans.map((product) => ({ id: product.id, sku: product.sku, brand_id: product.brand_id, group_name: product.group_name })),
    null,
    1,
  ),
  'utf8',
)
for (let i = 0; i < orphans.length; i += 50) {
  const slice = orphans.slice(i, i + 50)
  const results = await Promise.all(
    slice.map((product) => supabase.from('products').update({ group_name: '' }).eq('id', product.id)),
  )
  const failed = results.find((result) => result.error)
  if (failed) throw new Error(failed.error.message)
}
console.log('cleared:', orphans.length)
