import { loadEnv, connectAdmin, out, die } from './cli-common.mjs'

/**
 * 回填 spec_order：把**当前显示顺序**固化下来。
 *
 * 迁移后第一件事：以后重排显示数组不会改这份顺序，选品码的位置才稳定。
 * 只填空的，不覆盖已经有的（可重复跑）。
 */
loadEnv()
const { supabase } = await connectAdmin()

const PAGE = 500
let from = 0
let updated = 0
let skipped = 0

for (;;) {
  const { data, error } = await supabase
    .from('products')
    .select('id, specs, spec_order')
    .range(from, from + PAGE - 1)
  if (error) die(error.message)

  for (const row of data || []) {
    const existing = row.spec_order
    if (existing && Object.keys(existing).length) {
      skipped += 1
      continue
    }
    const specs = row.specs || {}
    const order = {}
    for (const [type, list] of Object.entries(specs)) {
      order[type] = (Array.isArray(list) ? list : [list]).map(String)
    }
    if (!Object.keys(order).length) {
      skipped += 1
      continue
    }
    const { error: writeError } = await supabase
      .from('products')
      .update({ spec_order: order })
      .eq('id', row.id)
    if (writeError) {
      out(`${row.id}: ${writeError.message}`)
      continue
    }
    updated += 1
  }

  if (!data || data.length < PAGE) break
  from += PAGE
}

out(`spec_order 回填完成：更新 ${updated} 个，跳过 ${skipped} 个。`)
