/**
 * Brand store（品牌字典）
 * ═══════════════════════
 *
 * `brands` 表的一层内存缓存（`supabase/24-brands.sql`）。所有需要"品牌 id →
 * 展示名"的地方都从这里取：前台卡片标签、后台列表、查单页、导入预览。
 *
 * 为什么不硬编码：品牌名单会变（这版就作废了 aoysky），而展示名是运营资产；
 * 硬编码意味着改一个名字要发一次版。
 *
 * 读失败的降级：`brandName()` 直接回 `id.toUpperCase()`，界面上显示 `FS` 而不是
 * 空白 —— 少一个品牌名，远好过整页报错。
 */

import { isConfigured, requireClient } from '../lib/supabase.js'
import { normaliseBrandId } from '../utils/brand.js'

let status = isConfigured ? 'idle' : 'ready'
let cache = []
let inflight = null
const listeners = new Set()

function notify() {
  for (const listener of listeners) listener()
}

/** 订阅变化（`useBrands` 用；也可以直接轮询 `getBrands()`） */
export function subscribeBrands(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getBrands() {
  return cache
}

export function getBrandStatus() {
  return status
}

/** id → 展示名；未知 id 回退成大写 id（永远不返回空） */
export function brandName(id) {
  const key = normaliseBrandId(id)
  if (!key) return ''
  const hit = cache.find((brand) => brand.id === key)
  if (hit) return hit.name
  if (key === 'sdms') return 'Saodimallsu'
  return key.toUpperCase()
}

/** 只要 id 列表（URL 校验、下拉框用） */
export function brandIds() {
  return cache.map((brand) => brand.id)
}

/**
 * 拉取品牌字典。
 *
 * 表还没建（24-brands.sql 没跑）时保持空数组并落到 `'missing'`：后台会显示
 * "品牌字典不可用"，而不是把每个商品都标成未知名。
 */
export async function loadBrands({ silent = false } = {}) {
  if (!isConfigured) return cache
  if (inflight) return inflight

  if (!silent) status = 'loading'

  inflight = (async () => {
    try {
      const { data, error } = await requireClient()
        .from('brands')
        .select('id, name, sort_order, active, logo_url, max_items')
        .order('sort_order', { ascending: true })

      if (error) throw error

      cache = (data || [])
        .filter((row) => row && row.id)
        .map((row) => ({
          id: normaliseBrandId(row.id),
          name: String(row.name || '').trim() || normaliseBrandId(row.id).toUpperCase(),
          sortOrder: Number(row.sort_order) || 0,
          active: row.active !== false,
          logoUrl: String(row.logo_url || '').trim(),
          maxItems:
            row.max_items === null || row.max_items === undefined || row.max_items === ''
              ? null
              : Math.max(0, Math.trunc(Number(row.max_items) || 0)),
        }))

      status = 'ready'
      notify()
      return cache
    } catch (err) {
      /* 表不存在 / 权限没配：保持空数组，界面走 id 兜底 */
      status = 'missing'
      notify()
      if (typeof console !== 'undefined') {
        console.warn('[brands] 读不到 brands 表，先跑 supabase/24-brands.sql', err?.message || err)
      }
      return cache
    } finally {
      inflight = null
    }
  })()

  return inflight
}

/** 测试用：注入一份品牌表，避免真的连库 */
export function __setBrandsForTests(list) {
  cache = (Array.isArray(list) ? list : []).map((brand) => ({
    id: normaliseBrandId(brand.id),
    name: String(brand.name || '').trim() || normaliseBrandId(brand.id).toUpperCase(),
    sortOrder: Number(brand.sortOrder ?? brand.sort_order) || 0,
    active: brand.active !== false,
  }))
  status = 'ready'
  notify()
}


/**
 * 设置某个品牌的选款件数上限。
 *
 * @param {string} id 品牌 id
 * @param {number|string|null} value 上限；空字符串 / null = 不限
 * @returns {Promise<Array>} 更新后的品牌表
 */
export async function setBrandMaxItems(id, value) {
  const brandId = normaliseBrandId(id)
  if (!brandId) throw new Error('brand id required')

  const raw = value === null || value === undefined ? '' : String(value).trim()
  const limit = raw === '' ? null : Math.max(0, Math.trunc(Number(raw) || 0))

  const client = requireClient()
  const { error } = await client.from('brands').update({ max_items: limit }).eq('id', brandId)
  if (error) throw new Error(error.message)

  cache = cache.map((brand) => (brand.id === brandId ? { ...brand, maxItems: limit } : brand))
  notify()
  return cache
}
