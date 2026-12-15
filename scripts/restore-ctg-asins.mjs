import { readFileSync } from 'node:fs'
import { loadEnv, connectAdmin } from './cli-common.mjs'

loadEnv()
const { supabase } = await connectAdmin()
const plans = JSON.parse(readFileSync('backups/pre-ctg-dedupe-asins.json', 'utf8'))

let restored = 0
for (const plan of plans) {
  const { data, error } = await supabase
    .from('asins')
    .select('variants')
    .eq('sku', plan.sku)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const variants = { ...(data?.variants || {}) }
  for (const drop of plan.drop) {
    if (!(drop.key in variants)) {
      variants[drop.key] = drop.value
      restored += 1
    }
  }
  const { error: updateError } = await supabase.from('asins').update({ variants }).eq('sku', plan.sku)
  if (updateError) throw new Error(updateError.message)
}
console.log('restored entries:', restored, '| products:', plans.length)
