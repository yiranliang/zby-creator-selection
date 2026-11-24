/**
 * 品牌（多品牌聚合）
 * ═════════════════
 *
 * 集团下的每个品牌在数据库里有一个短 id（`sdms` / `fs` / `ctg` …），商品的
 * `brand_id` 指向它，前台的 `?brand=` 也用它。**这里不硬编码品牌名单** ——
 * 名单只有一份，在 `brands` 表里（`supabase/24-brands.sql`），由
 * `store/brandStore.js` 读进内存。
 *
 * 本文件只放**纯函数**：URL 解析、匹配、展示。它们可以被 Node 直接 import 做
 * 单测，不需要 Supabase。
 */

/** URL 参数名。改这个等于改对外约定，别顺手改。 */
export const BRAND_PARAM = 'brand'

/**
 * `?brand=` 的解析结果。
 *
 * @typedef {{
 *   ids: string[],      // 归一后的品牌 id；空数组 = 不限品牌
 *   all: boolean,       // 缺省 / 空 / 'all' / '*' → 全品牌总览
 *   invalid: string[],  // 无法识别的值（UI 提示"已忽略"）
 *   mixed: boolean,     // 非单一品牌视图（卡片要显示品牌标签）
 * }} BrandFilter
 */

/** 归一一个品牌 id：去空白、转小写、去掉多余的分隔符 */
export function normaliseBrandId(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
}

/**
 * 解析 `?brand=`。
 *
 * 规则：
 *   · 没有参数、空字符串、`all`、`*` → 全品牌（`ids: []`）
 *   · `sdms` → 单品牌
 *   · `sdms,fs` / `sdms fs` / `SDMS,FISOEW` → 合并视图（去重、保持给定顺序）
 *   · 未知 id → 记进 `invalid`，不参与过滤（不白屏、不空列表）
 *
 * @param {string} search `location.search` 或任意 `?a=b` 串
 * @param {string[]} [known] 白名单（来自 brands 表）；传了才校验未知值
 * @returns {BrandFilter}
 */
export function parseBrandParam(search, known) {
  const raw = String(search ?? '')
  const query = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw
  const params = new URLSearchParams(query)
  const value = params.get(BRAND_PARAM)

  const allow =
    Array.isArray(known) && known.length
      ? new Set(known.map((id) => normaliseBrandId(id)))
      : null

  if (value === null) return { ids: [], all: true, invalid: [], mixed: true }

  const tokens = value
    .split(/[,;\s]+/)
    .map((token) => normaliseBrandId(token))
    .filter(Boolean)

  if (!tokens.length || tokens.some((token) => token === 'all' || token === '*')) {
    return { ids: [], all: true, invalid: [], mixed: true }
  }

  const ids = []
  const invalid = []
  for (const token of tokens) {
    if (allow && !allow.has(token)) {
      if (!invalid.includes(token)) invalid.push(token)
      continue
    }
    if (!ids.includes(token)) ids.push(token)
  }

  /* 全部都是未知品牌 → 退回全品牌，但把 invalid 交给 UI 提示。 */
  if (!ids.length) return { ids: [], all: true, invalid, mixed: true }

  return { ids, all: ids.length === 0, invalid, mixed: ids.length !== 1 }
}

/**
 * 商品是否落在当前品牌过滤内。
 * `ids` 为空（全品牌）时恒为 true。
 *
 * @param {{ brandId?: string }} product
 * @param {string[]} ids
 */
export function matchesBrand(product, ids) {
  if (!Array.isArray(ids) || !ids.length) return true
  const brand = normaliseBrandId(product?.brandId)
  return Boolean(brand) && ids.includes(brand)
}

/** 按品牌过滤一整个列表（不动原数组） */
export function filterByBrand(list, ids) {
  const items = Array.isArray(list) ? list : []
  if (!Array.isArray(ids) || !ids.length) return items.slice()
  return items.filter((product) => matchesBrand(product, ids))
}

/**
 * 卡片上那枚极小品牌标签的文案。
 *
 * 全大写、去掉多余空白：`Cicy Bell` → `CICY BELL`。
 * 用纯文字（无底色）是产品决定，样式在组件里，不在这里。
 */
export function brandBadgeText(name, fallback = '') {
  const text = String(name ?? '').trim() || String(fallback ?? '').trim()
  return text.replace(/\s+/g, ' ').toUpperCase()
}

/**
 * 把 `?brand=` 写回 URL（保留其它参数与 hash），用于切换品牌时不刷新页面。
 *
 * @param {string} currentHref 当前完整 URL
 * @param {string[]} ids 空数组 = 去掉参数（全品牌）
 * @returns {string} 新 URL
 */
export function withBrandParam(currentHref, ids) {
  const url = new URL(String(currentHref))
  const list = Array.isArray(ids) ? ids.filter(Boolean) : []
  if (list.length) url.searchParams.set(BRAND_PARAM, list.join(','))
  else url.searchParams.delete(BRAND_PARAM)
  return url.toString()
}
