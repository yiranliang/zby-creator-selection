/**
 * 顶部导航的固定顺序
 * ───────────────────
 * 顺序只在这里定义一次，桌面端与抽屉都从这里取，避免两处顺序漂移。
 *
 * 每一项目前只有两种形态：
 *   - `tag`：标签视图（NEW / BEST SELLER / AMAZON'S CHOICE / CHRISTMAS）
 *   - `sale`：秒杀专区
 * 分类入口（TRENDING / TOPS / BOTTOMS / SETS & DRESSES）在下一阶段接入，
 * 它们的数据来源是现有分类树，不需要新的数据结构。
 */
export const NAV_ORDER = [
  'new',
  'bestseller',
  'amazon',
  'trending',
  'tops',
  'bottoms',
  'sets-dresses',
  'christmas',
  'sale',
]

/** 只做了标签/秒杀这几项；分类入口先占位，未接入前不渲染。 */
export const NAV_ENTRIES = {
  new: { id: 'new', label: 'NEW', kind: 'tag' },
  bestseller: { id: 'bestseller', label: 'BEST SELLER', kind: 'tag' },
  amazon: { id: 'amazon', label: "AMAZON'S CHOICE", kind: 'tag' },
  christmas: { id: 'christmas', label: 'CHRISTMAS', kind: 'tag' },
  sale: { id: 'sale', label: 'SALE', kind: 'sale' },
}

/** 标签入口 → 视图 id（沿用 navViews 里的常量） */
export const TAG_ENTRY_VIEW = {
  new: '__new',
  bestseller: '__bestseller',
  amazon: '__amazon',
  christmas: '__holiday',
}

/**
 * 某个入口在当前品牌范围内该不该出现。
 * 「有商品才显示」是所有入口的统一规则，避免点了进空页。
 */
export function navEntryVisible(entryId, counts) {
  if (entryId === 'sale') return true
  return (counts?.[entryId] || 0) > 0
}
