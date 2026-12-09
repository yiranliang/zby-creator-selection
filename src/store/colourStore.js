/**
 * 颜色词库（中文 → 英文）
 * ═════════════════════
 * 导入表格里常出现中文颜色（黑色 / 裸粉色 / 豹纹色…），前台是英文站，需要统一。
 *
 * 规则：
 *   · 词库存在 `colour_terms`（zh 主键, en）；管理员可读可写；
 *   · 导入时命中词库就直接替换；
 *   · 没命中的中文颜色进入「翻译」弹窗，BD 手填英文 → 写回词库，下次自动命中。
 */

import { supabase, isConfigured } from '../lib/supabase.js'
import { CHINESE_COLOURS } from '../data/colourMap.js'

let cache = new Map()
let loaded = false
let inflight = null

const hasChinese = (value) => /[\u4e00-\u9fa5]/.test(String(value || ''))

/** 确保词库已加载（失败时退回代码里的内置表）。 */
export async function loadColourTerms({ force = false } = {}) {
  if (!isConfigured) return cache
  if (loaded && !force) return cache
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const { data, error } = await supabase.from('colour_terms').select('zh, en')
      if (error) throw error
      const next = new Map()
      for (const [zh, en] of Object.entries(CHINESE_COLOURS)) next.set(zh, en)
      for (const row of data || []) {
        const zh = String(row.zh || '').trim()
        const en = String(row.en || '').trim()
        if (zh && en) next.set(zh, en)
      }
      cache = next
      loaded = true
    } catch {
      /* 表还没建：至少用内置映射 */
      cache = new Map(Object.entries(CHINESE_COLOURS))
      loaded = true
    } finally {
      inflight = null
    }
    return cache
  })()

  return inflight
}

/** 已加载的对照表（Map）。未加载时返回内置部分。 */
export function getColourTerms() {
  return cache
}

/** 中文 → 英文；不是中文或没命中时原样返回。 */
export function translateColour(value) {
  const raw = String(value ?? '').trim()
  if (!raw || !hasChinese(raw)) return raw
  return cache.get(raw) || raw
}

/** 这批颜色里还有哪些中文词没有翻译。 */
export function unknownColours(values) {
  const out = []
  const seen = new Set()
  for (const value of values || []) {
    const raw = String(value ?? '').trim()
    if (!raw || !hasChinese(raw) || cache.has(raw) || seen.has(raw)) continue
    seen.add(raw)
    out.push(raw)
  }
  return out
}

/** 把 BD 填的翻译写回词库（并更新内存缓存）。 */
export async function saveColourTerms(entries) {
  const rows = Object.entries(entries || {})
    .map(([zh, en]) => ({ zh: String(zh).trim(), en: String(en || '').trim() }))
    .filter((row) => row.zh && row.en)
  if (!rows.length) return

  if (isConfigured) {
    const { error } = await supabase.from('colour_terms').upsert(rows, { onConflict: 'zh' })
    if (error) throw new Error(error.message)
  }
  for (const row of rows) cache.set(row.zh, row.en)
}

/**
 * 把整张表的颜色单元格替换成英文（只替换整格等于词库 key 的单元格，
 * 不碰标题、图片等其他列）。
 */
export function translateGridColours(grid) {
  return (grid || []).map((row) =>
    (row || []).map((cell) => {
      const raw = String(cell ?? '').trim()
      const en = cache.get(raw)
      return en || cell
    }),
  )
}

/** 表格里所有中文颜色值（去重）。 */
export function chineseColoursInGrid(grid) {
  const out = new Set()
  for (const row of grid || []) {
    for (const cell of row || []) {
      const raw = String(cell ?? '').trim()
      if (raw && hasChinese(raw)) out.add(raw)
    }
  }
  return [...out]
}
