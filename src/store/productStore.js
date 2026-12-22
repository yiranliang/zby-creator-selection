/**
 * Product store
 * ══════════════════════════════════════════════════════════
 * Single source of truth for the catalogue at runtime.
 *
 * WHY A STORE AND NOT DIRECT QUERIES
 * Every consumer — cards, detail sheet, encoder, decoder — must read the SAME
 * list, otherwise a code would be encoded against one catalogue and decoded
 * against another. So the network result lands in one cache and everything
 * subscribes to it.
 *
 * READS ARE SYNCHRONOUS, WRITES ARE ASYNC
 * `getProducts()` returns the cache. That keeps `utils/code.js` untouched: the
 * v3/v4 encoder and decoder are pure functions over a product array and must
 * not learn about promises. `loadProducts()` fills the cache; `createProduct`
 * and friends write to Postgres and patch the cache.
 *
 * NO LOCALSTORAGE
 * The catalogue lives in Supabase. The only local fallback is the shipped
 * `data/products.js`, and only when Supabase is not configured at all (Node
 * scripts, or a fresh clone before `.env` exists).
 */

import { supabase, isConfigured, requireClient } from '../lib/supabase.js'
import { loadAsins } from '../utils/asinStore.js'
import { products as DEFAULT_PRODUCTS } from '../data/products.js'
import { normalizeProduct, rowToProduct, productToRow, nextSpecOrder, UNCATEGORISED } from './mapping.js'
import { normaliseBadgeColor } from '../utils/badge.js'
import { BATCH_CHUNK, chunk } from '../utils/batchOps.js'
import { dropsCampaignTag } from '../utils/deal.js'

export { UNCATEGORISED }

/** idle → loading → ready | error */
let status = isConfigured ? 'idle' : 'ready'
let lastError = ''

/** Shipped data is only a fallback for the unconfigured case. */
let cache = isConfigured ? [] : DEFAULT_PRODUCTS.map(normalizeProduct)

/** id → sort_order, kept out of the product object so exports stay clean. */
const orderById = new Map()

const listeners = new Set()
const statusListeners = new Set()
let inflight = null

function notify() {
  listeners.forEach((fn) => fn())
  statusListeners.forEach((fn) => fn())
}

/* ── reads ───────────────────────────────────────────────────────────────── */

export function getProducts() {
  return cache
}

export function getCatalogueStatus() {
  return status
}

export function getCatalogueError() {
  return lastError
}

export function subscribeProducts(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function subscribeCatalogueStatus(listener) {
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}

/* ── loading ─────────────────────────────────────────────────────────────── */

/* Optional columns arrived with later scripts:
 *   sold_out_variants → supabase/05-sold-out.sql
 *   badge_color       → supabase/07-badge-color.sql
 *
 * Shipping the app before one of those runs must not take the storefront down —
 * a missing column fails the whole `select`, not just that field. So the first
 * query asks for everything, and whichever column is missing is dropped from the
 * column list and the query retried. Same tolerance `linkStore` gives a missing
 * `product_links` view.
 *
 * WRITES respect the same discovery: `badgeColumnAvailable` stays false until a
 * select actually returned the column, and `rowFor()` strips it from every write
 * payload until then. Without that, every save would fail with "column
 * badge_color does not exist" — and losing the ability to edit products is a far
 * worse outcome than losing the badge colour for a few minutes. */
const BASE_COLUMNS = 'id, sku, name, category, image, specs, variant_images, hidden, tag, sort_order, updated_at'
/* Five separate columns for one feature: a database that has run 09-deal.sql
 * has all five, and one that has not has none, so they are discovered (and
 * stripped from writes) individually like every other optional column. The
 * cost of that granularity is up to five extra probe attempts on a stale
 * database — paid once per page load, and only until the migration is run. */
const DEAL_COLUMNS = ['sale_start', 'sale_end', 'sale_price', 'original_price', 'discount_label']
/* ACC is two columns that always arrive together (10-acc.sql adds both), so it
 * gets one status like the deal card: "is the switch storable" is one question. */
const ACC_COLUMNS = ['acc_id', 'has_acc']
/* 副标签两列总是成对出现（11-*.sql 一条语句加两列），所以和 ACC 一样用
 * 一个状态问一次"副标签能不能存"。置顶权重单独一列：它和副标签是同一个
 * 迁移，但语义无关 —— 一个数据库跑到一半（只加了 sub_*）也该让置顶降级
 * 而不是整块失效。 */
const SUB_BADGE_COLUMNS = ['sub_tag', 'sub_badge_color']
/* 大促归属（13-campaign.sql）。和秒杀五列是两次迁移，所以单独一个状态：
 * 只跑过 09 的库照样能开秒杀，只是这批全部算常规 —— 前台两个 Tab 里
 * 大促那个为空、自动隐藏，"少了一个 Tab"不会看起来像坏了。 */
const CAMPAIGN_COLUMN = 'is_campaign'
/* 图片数（15-photo-count.sql）。单独一列、单独一个开关：它是**只读**的派生值
 * （触发器维护），前端永远不写；有它，后台列表就能不带 `variant_images`。 */
const PHOTO_COUNT_COLUMN = 'photo_count'

/** PostgREST 单次返回上限；读全表时按这个分页。 */
const PAGE_ROWS = 1000
const OPTIONAL_COLUMNS = [
  'sold_out_variants',
  'badge_color',
  'is_teaser',
  'is_holiday',
  ...DEAL_COLUMNS,
  CAMPAIGN_COLUMN,
  ...ACC_COLUMNS,
  ...SUB_BADGE_COLUMNS,
  'deal_priority',
  'category_pins',
  'spec_order',
  'variant_ids',
  'free_only',
  'group_name',
  'brand_id',
  PHOTO_COUNT_COLUMN,
]

/* What an absent optional column means for the operator, and the SQL that adds
 * it. Kept next to the list so a new optional column cannot ship without an
 * honest warning. */
const ABSENT_HINTS = {
  sold_out_variants: { meaning: '「全部有货」', sql: 'supabase/05-sold-out.sql' },
  badge_color: { meaning: '「标签无自定义颜色」', sql: 'supabase/07-badge-color.sql' },
  is_teaser: { meaning: '「全部不是预告」', sql: 'supabase/08-teaser.sql' },
  is_holiday: { meaning: '「全部不是节日特选」', sql: 'supabase/19-holiday.sql' },
  is_campaign: { meaning: '「全部算常规秒杀」', sql: 'supabase/13-campaign.sql' },
  sale_start: { meaning: '「全部没有秒杀」', sql: 'supabase/09-deal.sql' },
  sale_end: { meaning: '「全部没有秒杀」', sql: 'supabase/09-deal.sql' },
  sale_price: { meaning: '「全部没有秒杀」', sql: 'supabase/09-deal.sql' },
  original_price: { meaning: '「全部没有秒杀」', sql: 'supabase/09-deal.sql' },
  discount_label: { meaning: '「全部没有秒杀」', sql: 'supabase/09-deal.sql' },
  acc_id: { meaning: '「全部没有 ACC 佣金」', sql: 'supabase/10-acc.sql' },
  has_acc: { meaning: '「全部没有 ACC 佣金」', sql: 'supabase/10-acc.sql' },
  sub_tag: { meaning: '「全部没有副标签」', sql: 'supabase/11-sub-badge-deal-priority.sql' },
  sub_badge_color: { meaning: '「全部没有副标签」', sql: 'supabase/11-sub-badge-deal-priority.sql' },
  deal_priority: { meaning: '「秒杀专区全部不置顶」', sql: 'supabase/11-sub-badge-deal-priority.sql' },
  category_pins: { meaning: '「分类内全部不置顶」', sql: 'supabase/23-category-pins.sql' },
  photo_count: { meaning: '「列表仍会带上变体图 JSON」', sql: 'supabase/15-photo-count.sql' },
  variant_ids: { meaning: '「新 code 仍用哈希兜底，颜色改名暂不保留旧码」', sql: 'supabase/42-variant-ids.sql' },
}

/** Columns the database turned out not to have (yet). */
const missingColumns = new Set()
let badgeColumnAvailable = false
/* Tri-state: 'unknown' until a read has actually answered the question. The
 * admin UI reads this so a picked badge colour cannot silently vanish — see
 * `getBadgeColumnStatus` below. */
let badgeColumnStatus = 'unknown'
let teaserColumnAvailable = false
let holidayColumnAvailable = false
let teaserColumnStatus = 'unknown'
let holidayColumnStatus = 'unknown'
let campaignColumnAvailable = false
let campaignColumnStatus = 'unknown'
let dealColumnStatus = 'unknown'
let accColumnAvailable = false
let accColumnStatus = 'unknown'
let subBadgeAvailable = false
let subBadgeStatus = 'unknown'
let priorityColumnAvailable = false
let priorityColumnStatus = 'unknown'
/* 23-category-pins.sql：分类内置顶。缺列时按钮会明确报错，而不是静默丢掉。 */
let pinsColumnAvailable = false
let pinsColumnStatus = 'unknown'
let brandColumnAvailable = false
let brandColumnStatus = 'unknown'
/* 15-photo-count.sql。有它，列表就能省掉 `variant_images`。 */
let photoCountAvailable = false
let photoCountStatus = 'unknown'

/**
 * 目录当前是"轻列表"还是"全量"。
 *
 * `light` = 这一轮拉的是列表形状（没有 `variant_images`，只有 `photo_count`），
 * 所以缓存里的商品**不完整**：编辑器要保存它之前必须先把整行拉下来，否则
 * 空着的 `variant_images` 会被当成"这个商品没有专属图"写回库里 —— 那是删数据，
 * 不是保存。
 */
let lightMode = false
/** 哪些商品的 `variant_images` 没加载（轻列表拉进来的那些）。 */
const partialIds = new Set()
/* Five missing columns would otherwise print five identical warnings on every
 * cold load. One per SQL file is enough to act on. */
const warnedSqlFiles = new Set()

/**
 * Can a badge colour be stored right now?
 *
 * `'missing'` is the honest answer on a database that has not run
 * `supabase/07-badge-color.sql`: the column is stripped from every write, so the
 * colour the admin picked is dropped and the storefront keeps rendering the
 * default charcoal pill. That is a data-loss-shaped bug that looks like a CSS
 * bug, so both the editor and the save toast ask this and say so out loud.
 *
 * @returns {'unknown' | 'ok' | 'missing'}
 */
export function getBadgeColumnStatus() {
  return badgeColumnStatus
}

/**
 * Can the Coming Soon flag be stored right now?
 *
 * Same shape as `getBadgeColumnStatus`: `'missing'` means
 * `supabase/08-teaser.sql` has not been run, the column is stripped from every
 * write, and the editor must say so instead of letting the switch look saved.
 *
 * @returns {'unknown' | 'ok' | 'missing'}
 */
/**
 * 节日特选这一列（`is_holiday`，19-holiday.sql）在不在。
 * 不在时开关「看起来能点、其实存不进去」—— 编辑器据此提示运营跑迁移。
 */
export function getHolidayColumnStatus() {
  return holidayColumnStatus
}

export function getTeaserColumnStatus() {
  return teaserColumnStatus
}

/**
 * 大促归属能不能存？（`supabase/13-campaign.sql`）
 *
 * `'missing'` 表示那条迁移没跑：`is_campaign` 从每次写入里剔掉，导入弹窗里
 * 选的「Campaign Deals」会静默变成「常规」—— 前台不会报错，只是所有秒杀都
 * 挤在常规 Tab 里。所以导入/批量弹窗要能问出这个状态并说出来。
 *
 * @returns {'unknown' | 'ok' | 'missing'}
 */
export function getCampaignColumnStatus() {
  return campaignColumnStatus
}

/**
 * Can the flash-sale fields be stored right now?
 *
 * One status for five columns: the editor shows one card, so it asks one
 * question. `'missing'` means at least one of them is absent — writing that
 * payload is stripped column by column, so a half-migrated database would save
 * three of five fields and look like it worked. The editor says so instead.
 *
 * @returns {'unknown' | 'ok' | 'missing'}
 */
export function getDealColumnStatus() {
  return dealColumnStatus
}

/**
 * Can the ACC switch be stored right now?
 *
 * `'missing'` means `supabase/10-acc.sql` has not been run: the two columns are
 * stripped from each write, so the switch looks saved and the storefront shows
 * nothing. The editor says so instead of letting it look done.
 *
 * @returns {'unknown' | 'ok' | 'missing'}
 */
export function getAccColumnStatus() {
  return accColumnStatus
}

/**
 * 副标签（右上角）能不能存？
 *
 * `'missing'` 表示 11-sub-badge-deal-priority.sql 没跑：两列从每次写入里
 * 被剔掉，后台填的副标签会静静消失。和标签颜色同一条逻辑 —— 存不进去就
 * 要当面说，不能让运营以为是前台没渲染。
 *
 * @returns {'unknown' | 'ok' | 'missing'}
 */
export function getSubBadgeStatus() {
  return subBadgeStatus
}

/**
 * 秒杀专区置顶权重能不能存？单独一个状态，理由见 SUB_BADGE_COLUMNS 的注释。
 *
 * @returns {'unknown' | 'ok' | 'missing'}
 */
export function getPriorityColumnStatus() {
  return priorityColumnStatus
}

/**
 * Monotonic counter, bumped by every local write that changes `sort_order`.
 *
 * WHY IT EXISTS — the bug it kills
 * A SELECT that left before a reorder can land after it. Its payload then
 * describes the order the catalogue had *before* the drop, and applying it
 * snaps the list back to where it started while the database already holds the
 * new order. That reads as "saving a product reset my drag": the save was
 * innocent — it fired a realtime refetch, `loadProducts` handed back the
 * request already in flight from before the reorder (see the `inflight`
 * guard), and that stale response overwrote the cache.
 *
 * So a read records the epoch before it starts, and refuses to apply a payload
 * whose epoch no longer matches: it reads again instead. Two rounds are enough
 * for any human-scale race; the loop is capped so a pathological channel
 * cannot spin forever.
 */
let orderEpoch = 0

/** Rows in `sort_order` order. The query already asks for it — this is the belt
 *  to that braces, so the cache can never depend on PostgREST honouring an
 *  `order` clause (and a hand-edited/legacy response cannot reorder the admin
 *  list either). */
function sortRows(rows) {
  return [...rows].sort((a, b) => {
    const diff = (a.sort_order ?? 0) - (b.sort_order ?? 0)
    return diff !== 0 ? diff : String(a.id).localeCompare(String(b.id))
  })
}

function selectColumns() {
  const extra = OPTIONAL_COLUMNS.filter((column) => !missingColumns.has(column))
  return extra.length ? `${BASE_COLUMNS}, ${extra.join(', ')}` : BASE_COLUMNS
}

/**
 * 列表形状：**去掉 `variant_images`**，保留其它所有列。
 *
 * 那一列整张表里体积最不可控（每个颜色一条 CDN URL），而后台列表只需要
 * "有几张图"—— 那正好是 `photo_count`。`specs` / `sold_out_variants` 很小，
 * 而且"缺 ASIN 红点"和"断货筛选"要靠它们，所以留着。
 */
function listColumns() {
  return selectColumns()
    .split(',')
    .map((column) => column.trim())
    .filter((column) => column && column !== 'variant_images')
    .join(', ')
}

function queryProducts(columns, brands, from = 0, to = PAGE_ROWS - 1) {
  let query = requireClient()
    .from('products')
    .select(columns)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to)

  const ids = Array.isArray(brands) ? brands.filter(Boolean) : []
  if (ids.length) query = query.in('brand_id', ids)
  return query
}

/**
 * Which optional columns does this database actually have?
 *
 * `select('*')` on ONE row answers it in a single request, and it cannot fail:
 * the keys that come back ARE the columns. The obvious alternative — ask for
 * everything, drop the column named in the error, retry — costs one round trip
 * per absent optional column, and a database that has not run 05 / 07 / 08 / 09
 * has SIX of them. Measured on the gate: 21 rejected requests per run became
 * 105 the moment 09-deal.sql added five columns, i.e. five extra round trips
 * before the catalogue lands, on the one screen where a delay is most visible.
 *
 * Returns `null` when the table is empty (no row to read the shape from) — the
 * caller then falls back to the retry loop, which still works.
 *
 * @returns {Promise<Set<string>|null>}
 */
async function probeColumns() {
  const { data, error } = await requireClient().from('products').select('*').limit(1)
  if (error || !Array.isArray(data) || !data.length) return null
  return new Set(Object.keys(data[0]))
}

/** Say which migration is missing — once per SQL file, not once per column. */
function warnAbsent(absent) {
  const hint = ABSENT_HINTS[absent] || { meaning: '默认值', sql: 'supabase/01-schema.sql' }
  if (warnedSqlFiles.has(hint.sql)) return
  warnedSqlFiles.add(hint.sql)
  console.warn(
    `[products] ${absent} 列不存在，本次按${hint.meaning}处理。` +
      `在 Supabase SQL Editor 里跑一次 ${hint.sql} 即可。`,
  )
}

/**
 * One read, retried without any optional column the database does not have.
 * Returns the rows plus the column list that produced them, so the caller knows
 * whether `badge_color` can be written.
 */
/**
 * 额外分类归属（21-product-categories.sql）。
 *
 * 一次小查询：`product_id, category`。表还没建时静默返回空 Map —— 菜单和筛选
 * 会自动退回"只看主分类"，行为与迁移前一致。
 */
/** id → 额外分类。目录加载时填一次，其它读路径都从这里补。 */
let membershipsById = new Map()
/* 成员表只拉一次：索引、后台目录、编辑器都会调 loadCategoryMembers。 */
let membershipsLoaded = false

/**
 * 给单个商品补上 `categories`（主分类 + 额外归属）。
 *
 * 关键：编辑器打开时走的是 `loadProduct` 的整行读取，这条路径不经过目录缓存，
 * 所以如果不在这里补，编辑器看到的商品就"没有额外分类" —— 一保存就把成员行
 * 全删了（"整个分类消失"就是这么来的）。
 */
function withMemberships(product) {
  if (!product) return product
  const extra = membershipsById.get(String(product.id)) || []
  const all = [product.category, ...extra]
    .map((name) => String(name ?? '').trim())
    .filter(Boolean)
  const unique = [...new Set(all)]
  if (unique.length <= 1) {
    const { categories: _dropped, ...rest } = product
    return rest
  }
  return { ...product, categories: unique }
}

/** 批量的"同时归类/取消归类"写完成员表后，把成员缓存与商品缓存一起刷新。 */
async function refreshMembershipCache() {
  membershipsLoaded = false
  await loadCategoryMembers()
  cache = cache.map((product) => withMemberships(product))
}

async function loadCategoryMembers() {
  if (membershipsLoaded) return membershipsById
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('product_categories')
      .select('product_id, category, created_at')
    if (error) return new Map()

    /* 历史回填识别：`21-product-categories.sql` 当年一次性给每件商品插了一行
     * "当时的主分类"。这批行的 created_at 全部落在同一秒里，之后运营手动加的
     * （"同时归入"）都晚得多。所以"最早那一簇"就是回填，不能当成额外分类 ——
     * 否则改主分类后它会被当成用户设置、原样写回去，表现为"旧分类自动变同时
     * 归入"。 */
    const rows = data || []
    const times = rows
      .map((row) => Date.parse(row.created_at))
      .filter((value) => Number.isFinite(value))
    const earliest = times.length ? Math.min(...times) : 0
    const cutoff = earliest + 2000

    /* 回填 = **同一瞬间插入的一大批**（21-product-categories.sql 当时写了 324 行）。
     *
     * 必须要求"至少 50 行"：回填行被清掉之后，最早的几行就是运营手工加的
     * "同时归入"，按旧逻辑每次加载都会把最早的一小簇删掉 —— 每开一次后台就
     * 少几条额外分类（真实踩过，已造成数据丢失）。
     *
     * 少于 50 行的一簇一律当用户数据：不排除、更不删除。 */
    const cluster = rows.filter((row) => {
      const t = Date.parse(row.created_at)
      return Number.isFinite(t) && t <= cutoff
    })
    const hasBackfillCluster = cluster.length >= 50
    const isBackfill = (row) => {
      if (!hasBackfillCluster) return false
      const t = Date.parse(row.created_at)
      return Number.isFinite(t) && t <= cutoff
    }

    const map = new Map()
    for (const row of rows.filter((row) => !isBackfill(row))) {
      const id = String(row.product_id ?? '')
      const category = String(row.category ?? '').trim()
      if (!id || !category) continue
      if (!map.has(id)) map.set(id, [])
      map.get(id).push(category)
    }
    membershipsById = map
    membershipsLoaded = true

    /* 一次性清理：只删"最早那一簇"的行，绝不碰之后手动加的。 */
    if (hasBackfillCluster) {
      try {
        const { error: purgeError } = await client
          .from('product_categories')
          .delete()
          .lte('created_at', new Date(cutoff).toISOString())
        if (purgeError) {
          /* 前台匿名没有写权限，属于预期情况 */
        }
      } catch {
        /* 忽略：读路径不能因为清理失败而挂掉 */
      }
    }

    return map
  } catch {
    return new Map()
  }
}

async function fetchCatalogueRows({ light = false, brands } = {}) {
  /* One probe first: on a fully migrated database this is the only extra
   * request, and on a stale one it replaces up to six failures with one
   * success. */
  const present = await probeColumns()
  if (present) {
    for (const column of OPTIONAL_COLUMNS) {
      if (present.has(column)) continue
      missingColumns.add(column)
      warnAbsent(column)
    }
    photoCountAvailable = present.has(PHOTO_COUNT_COLUMN)
    photoCountStatus = photoCountAvailable ? 'ok' : 'missing'
  }

  for (let attempt = 0; attempt <= OPTIONAL_COLUMNS.length; attempt++) {
    /* 轻列表只在 `photo_count` 真的存在时才省得到东西：没有那一列，
     * 「N 张图」只能靠数 `variant_images`，于是老老实实退回全量。 */
    const columns = light && photoCountAvailable ? listColumns() : selectColumns()

    /* 分页读：Supabase/PostgREST 单次最多返回 1000 行（项目设置里的 Max rows），
     * 商品超过 1000 件时，后面的商品会整批消失。 */
    let all = []
    let failed = null
    for (let page = 0; ; page += 1) {
      const from = page * PAGE_ROWS
      const { data, error } = await queryProducts(columns, brands, from, from + PAGE_ROWS - 1)
      if (error) {
        failed = error
        break
      }
      all = all.concat(data || [])
      if (!data || data.length < PAGE_ROWS) break
    }

    if (!failed) return { data: all, columns }

    const absent = OPTIONAL_COLUMNS.find(
      (column) => !missingColumns.has(column) && new RegExp(column, 'i').test(failed.message),
    )
    if (!absent) throw new Error(failed.message)

    missingColumns.add(absent)
    warnAbsent(absent)
  }
  throw new Error('products: no readable column set')
}

/** A write payload the database will accept — optional columns stripped if absent. */
function rowFor(product, options) {
  const row = productToRow(product, options)
  if (!badgeColumnAvailable) delete row.badge_color
  if (!brandColumnAvailable) delete row.brand_id
  if (!teaserColumnAvailable) delete row.is_teaser
  if (!holidayColumnAvailable) delete row.is_holiday
  if (!campaignColumnAvailable) delete row.is_campaign
  if (missingColumns.has('free_only')) delete row.free_only
  if (missingColumns.has('group_name')) delete row.group_name
  if (missingColumns.has('spec_order')) delete row.spec_order
  if (missingColumns.has('variant_ids')) delete row.variant_ids
  if (missingColumns.has('sold_out_variants')) delete row.sold_out_variants
  for (const column of DEAL_COLUMNS) if (missingColumns.has(column)) delete row[column]
  if (!accColumnAvailable) {
    delete row.acc_id
    delete row.has_acc
  }
  if (!subBadgeAvailable) {
    delete row.sub_tag
    delete row.sub_badge_color
  }
  if (!priorityColumnAvailable) delete row.deal_priority
  return row
}

/**
 * 把一次写入的结果应用到缓存里的某一行 —— **不需要数据库把整行回传**。
 *
 * 这是省 Egress 的关键一步：以前每次 `update`/`upsert` 都链一个 `.select()`，
 * 让 PostgREST 把修改后的**整行**（含 `specs` / `variant_images` 这些大 JSON）
 * 回传一遍。批量改 300 件的标签，等于把整个目录下载了一次 —— 而我们本来就知道
 * 自己写进去了什么。
 *
 * 走 `productToRow` → `rowToProduct` 这一圈，是为了让它和"真实回读"走**同一套
 * 归一化**（空串变缺省、颜色规范化、可选列的取舍），否则本地缓存会和下次
 * 刷新后的数据长得不一样，界面先显示一份、刷新后又变一次。
 *
 * @param {string} id
 * @param {object} columns snake_case，和数据库同一套键
 */
function patchCachedRow(id, columns) {
  const key = String(id)
  cache = cache.map((product) => {
    if (String(product.id) !== key) return product
    const row = productToRow(product)
    return rowToProduct({
      ...row,
      id: product.id,
      sort_order: orderById.get(key) ?? 0,
      ...columns,
    })
  })
}

/**
 * Fetch the whole catalogue.
 *
 * `silent` keeps the current UI on screen — used by realtime, where flashing a
 * skeleton on every remote edit would be worse than a 200 ms stale view.
 *
 * `light` 拉"列表形状"（不带 `variant_images`）：后台列表用，省掉最重的一列。
 * 拉完这些商品会被标记成 **partial**，编辑器在保存前必须先把整行取回来
 * （`loadProduct`），否则空 JSON 会被写回去把图删了。数据库没有 `photo_count`
 * 时自动退回全量 —— 宁可多传流量，也不能让界面少一个标签。
 *
 * @param {{ silent?: boolean, light?: boolean }} [options]
 */
export async function loadProducts({ silent = false, light, brands } = {}) {
  if (!isConfigured) return cache

  const wantLight = light === undefined ? lightMode : Boolean(light)

  /* 形状不同的请求不能共用同一个 in-flight：把"轻列表"的结果交给前台，前台
   * 就会少掉每个颜色的实拍图。先等当前这次落地，再按需要的形状拉一次。 */
  if (inflight) {
    await inflight.catch(() => {})
    if (wantLight === lightMode) return cache
  }

  if (!silent) {
    /* A hydrated grid must never blink back to a skeleton: `loading` is only
     * for "nothing to show yet". A background refresh of an already-painted
     * catalogue keeps status 'ready' and swaps the data underneath. */
    status = cache.length ? 'ready' : 'loading'
    notify()
  }

  inflight = (async () => {
    try {
      /* Read → check → maybe read again. A payload fetched before the epoch
       * moved is a snapshot of the old order, so it is thrown away rather than
       * shown; the second read (issued after the reorder committed) is the one
       * that agrees with the database. */
      let result = { data: [], columns: selectColumns() }
      for (let attempt = 0; attempt < 3; attempt++) {
        const epoch = orderEpoch
        result = await fetchCatalogueRows({ light: wantLight, brands })
        if (epoch === orderEpoch) break
      }

      const { data, columns } = result
      const rows = sortRows(data || [])
      badgeColumnAvailable = columns.includes('badge_color')
      /* Only now is the question answered — set it before `notify()` so the
       * first render that sees the catalogue also sees the truth. */
      badgeColumnStatus = badgeColumnAvailable ? 'ok' : 'missing'
      teaserColumnAvailable = columns.includes('is_teaser')
      teaserColumnStatus = teaserColumnAvailable ? 'ok' : 'missing'
  holidayColumnAvailable = columns.includes('is_holiday')
  holidayColumnStatus = holidayColumnAvailable ? 'ok' : 'missing'
      campaignColumnAvailable = columns.includes('is_campaign')
      campaignColumnStatus = campaignColumnAvailable ? 'ok' : 'missing'
      /* All five or none: a partially migrated database is exactly the case the
       * editor must refuse to pretend about. */
      dealColumnStatus = DEAL_COLUMNS.every((column) => columns.includes(column)) ? 'ok' : 'missing'
      /* Both columns or neither — 10-acc.sql adds them in one statement. */
      accColumnAvailable = ACC_COLUMNS.every((column) => columns.includes(column))
      accColumnStatus = accColumnAvailable ? 'ok' : 'missing'
      subBadgeAvailable = SUB_BADGE_COLUMNS.every((column) => columns.includes(column))
      subBadgeStatus = subBadgeAvailable ? 'ok' : 'missing'
      priorityColumnAvailable = columns.includes('deal_priority')
      priorityColumnStatus = priorityColumnAvailable ? 'ok' : 'missing'
      pinsColumnAvailable = columns.includes('category_pins')
      pinsColumnStatus = pinsColumnAvailable ? 'ok' : 'missing'
      brandColumnAvailable = columns.includes('brand_id')
      brandColumnStatus = brandColumnAvailable ? 'ok' : 'missing'
      photoCountAvailable = columns.includes(PHOTO_COUNT_COLUMN)
      photoCountStatus = photoCountAvailable ? 'ok' : 'missing'

      /* 多分类归属：主分类永远在里面，额外分类按成员表补齐。 */
      await loadCategoryMembers()
      cache = rows.map((row) =>
    withMemberships({ ...rowToProduct(row), brandSort: Number(row.brand_sort) || 0 }),
  )
      orderById.clear()
      for (const row of rows) orderById.set(row.id, row.sort_order ?? 0)

      /* 轻列表 = 这些商品的 `variant_images` 根本没请求过。记住这个事实，
       * 编辑器保存前要拿它当闸门。 */
      lightMode = wantLight && !columns.includes('variant_images')
      partialIds.clear()
      if (lightMode) for (const row of rows) partialIds.add(String(row.id))

      /* 轻列表不写本地快照：那份快照是"数据库连不上时的兜底目录"，写进一批
       * 没有图的数据，下次离线打开就变成"所有商品都没图"。 */
      if (!lightMode) persistCatalogue(rows)

      status = 'ready'
      lastError = ''
    } catch (error) {
      status = 'error'
      lastError = error.message
      throw error
    } finally {
      inflight = null
      notify()
    }
  })()

  return inflight
}

/** 缓存里的商品是不是"只拉过列表列"（没有 `variant_images`）。 */
export function isProductPartial(id) {
  return partialIds.has(String(id))
}

/** 当前目录是轻列表还是全量？ */
export function isCatalogueLight() {
  return lightMode
}

/**
 * 单条拉一个商品的**整行**，合并进缓存，并解除它的 partial 标记。
 *
 * 编辑器打开 partial 商品前必须走这条路：`select('*')` 只有一行（含
 * `variant_images`），比整目录重拉便宜两个数量级；同一个商品并发打开只发一次
 * 请求（`detailInflight`），拉过一次之后就是纯缓存。
 *
 * @param {string} id
 * @returns {Promise<object|null>} 完整商品；失败时抛错（调用方不该继续打开编辑器）
 */
const detailInflight = new Map()

export async function loadProduct(id, { force = false } = {}) {
  const key = String(id)
  const cached = cache.find((product) => String(product.id) === key)

  if (!isConfigured) return cached || null
  if (!force && cached && !partialIds.has(key)) return cached
  if (detailInflight.has(key)) return detailInflight.get(key)

  const job = (async () => {
    const { data, error } = await requireClient()
      .from('products')
      .select('*')
      .eq('id', key)
      .single()

    if (error) throw new Error(error.message)

    const product = withMemberships(rowToProduct(data))
    const known = cache.some((item) => String(item.id) === key)
    cache = known
      ? cache.map((item) => (String(item.id) === key ? product : item))
      : [...cache, product]
    orderById.set(key, data.sort_order ?? orderById.get(key) ?? 0)
    partialIds.delete(key)
    notify()
    return product
  })()

  detailInflight.set(key, job)
  try {
    return await job
  } finally {
    detailInflight.delete(key)
  }
}

/**
 * 把一条 realtime 事件直接应用进缓存 —— **不再整目录重拉**。
 *
 * Supabase 的 `postgres_changes` 在 INSERT/UPDATE 时带回**整行**（`new`），
 * 这正是缓存需要的东西；DELETE 只带主键（`old.id`）。应用完重排一次顺序即可，
 * `sort_order` 的连带变化由 `orderById + resort()` 处理，所以拖拽排序不受影响。
 *
 * 返回 `false` 表示"这条事件没法用"（没有 id、形状不认识），调用方应当退回
 * 一次全量刷新 —— 宁可多一次请求，也不能让界面停在错误状态。
 *
 * @param {{ eventType?: string, event?: string, new?: object, old?: object }} payload
 * @returns {boolean}
 */
export function applyProductEvent(payload) {
  const event = String(payload?.eventType || payload?.event || '').toUpperCase()
  const row = payload?.new
  const old = payload?.old

  if (event === 'DELETE' || (!row?.id && old?.id)) {
    const id = String(old?.id ?? '')
    if (!id) return false
    cache = cache.filter((product) => String(product.id) !== id)
    orderById.delete(id)
    partialIds.delete(id)
    resort()
    notify()
    return true
  }

  if (!row || !row.id) return false

  const id = String(row.id)
  const product = withMemberships(rowToProduct(row))
  cache = cache.some((item) => String(item.id) === id)
    ? cache.map((item) => (String(item.id) === id ? product : item))
    : [...cache, product]

  orderById.set(id, row.sort_order ?? orderById.get(id) ?? 0)
  /* 事件带回的是整行，所以这个商品的 `variant_images` 现在是齐的。 */
  partialIds.delete(id)
  resort()
  notify()
  return true
}

/** Load once, for callers that must not proceed without a catalogue. */
export async function ensureCatalogue() {
  /* 后台商品列表用的是轻量目录（不含每个颜色的实拍图）。解码/查单必须拿
   * 完整目录，否则颜色规格图会被主图顶替 —— 这正是解码清单里图片不对的原因。 */
  const incomplete = lightMode || partialIds.size > 0
  if (status === 'ready' && cache.length && !incomplete) return cache
  await loadProducts({ silent: status === 'ready', light: false })
  return cache
}

/* ── writes ──────────────────────────────────────────────────────────────── */

function sortOrderForNewProduct(position = 'bottom') {
  let max = -1
  let min = Number.POSITIVE_INFINITY
  for (const value of orderById.values()) {
    const n = Number(value)
    if (!Number.isFinite(n)) continue
    max = Math.max(max, n)
    min = Math.min(min, n)
  }
  if (position === 'top') return (Number.isFinite(min) ? min : 0) - 1
  return max + 1
}

/**
 * Insert. The id comes from the database sequence (`p140`, `p141`, …) — never
 * from the client, so two admins adding at the same moment cannot collide and
 * a deleted id is never reissued.
 */
/**
 * 下一个商品 id（p001 形式）。
 *
 * 数据库的默认值来自 products_id_seq，但服务端脚本曾经带显式 id 批量导入，
 * 序列会落后于现有最大编号 —— 再让数据库分配就会撞主键。这里按缓存里的最大
 * 编号 +1 自己算，并在冲突时重试；序列只作为兜底。
 */
function nextProductId() {
  let max = 0
  for (const item of cache) {
    const match = /^p(\d+)$/.exec(String(item?.id || ''))
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `p${String(max + 1).padStart(3, '0')}`
}

export async function createProduct(product, { position = 'bottom' } = {}) {
  /* 显式给 id：不依赖数据库序列（它可能落后于显式导入过的 pNNN）。 */
  for (let attempt = 0; attempt < 3; attempt += 1) {
    /* 导入的行自带 sort_order（批量放最前/最后）；单条新增按 position 计算。 */
    const explicitOrder = Number(product?.sort_order)
    const row = rowFor({ ...product, specOrder: nextSpecOrder({}, {}, product?.specs) }, {
      sortOrder: Number.isFinite(explicitOrder) ? explicitOrder : sortOrderForNewProduct(position),
    })
    row.id = nextProductId()

    /* 只要 `id`（数据库分配的）和 `sort_order`。整行回传等于把刚写进去的
     * `specs` / `variant_images` 再下载一遍 —— 而我们手里就有这些值。 */
    const { data, error } = await requireClient()
      .from('products')
      .insert(row)
      .select('id, sort_order')
      .single()

    if (!error) {
      cache = [
        ...cache,
        withMemberships(rowToProduct({ ...row, id: data.id, sort_order: data.sort_order ?? 0 })),
      ]
      orderById.set(data.id, data.sort_order ?? 0)
      /* A new product lands at `max + 1`, i.e. last — `resort()` is what enforces
       * that from the data instead of trusting the append. */
      resort()
      return data.id
    }

    /* 并发/缓存过期导致的 id 冲突：刷新一次再试，别的错误直接抛。 */
    if (!/duplicate key|23505/i.test(String(error.message || ''))) {
      throw new Error(error.message)
    }
    await loadProducts({ silent: true }).catch(() => {})
  }
  throw new Error('商品 id 连续冲突，请刷新页面后重试')
}

export async function updateProduct(id, patch, options = {}) {
  /* 硬闸门：轻列表里的商品没有 `variant_images`，整行保存会把空 JSON 写回去，
   * 把那件商品已经补好的图**全部删掉**。这条路径不允许"尽力而为"——宁可报错，
   * 让界面重新打开一次编辑器（`loadProduct` 会先把整行取回来）。 */
  if (partialIds.has(String(id))) {
    throw new Error('商品完整数据还没加载完，已拒绝保存（否则会清空图片）。请重新打开编辑器。')
  }

  const current = cache.find((product) => product.id === id) || {}
  const nextOrder = patch.specs
    ? nextSpecOrder(current.specOrder, current.specs, patch.specs)
    : current.specOrder
  const row = rowFor({ ...current, ...patch, ...(nextOrder ? { specOrder: nextOrder } : {}) }, { id })

  /* A save never moves a row. `productToRow` only emits `sort_order` when the
   * caller passes it explicitly (creation does; an edit does not), and this
   * delete is the belt to that brace: a stale `sort_order` smuggled onto the
   * patch — from a draft, a snapshot, a console call — cannot roll a drag back. */
  delete row.sort_order

  if (!badgeColumnAvailable && row.badge_color === undefined && patch?.badgeColor) {
    /* The UI let a colour be picked on a database that has no column for it. Say
     * so once, instead of quietly losing it on the next reload. */
    console.warn('[products] badge_color 列不存在，标签颜色未保存。先跑 supabase/07-badge-color.sql。')
  }

  if (!holidayColumnAvailable && patch?.isHoliday !== undefined) {
    console.warn('[products] is_holiday 列不存在，节日特选开关未保存。先跑 supabase/19-holiday.sql。')
  }

  if (!teaserColumnAvailable && row.is_teaser === undefined && patch?.isTeaser !== undefined) {
    /* Same shape as the badge warning: the switch looked saved but the column
     * is absent, so the next read comes back as "not a teaser". */
    console.warn('[products] is_teaser 列不存在，Coming Soon 开关未保存。先跑 supabase/08-teaser.sql。')
  }

  /* The editor's own banner covers the common case; this is for the other
   * paths (a console call, an import, a stale tab) where nobody looked at it. */
  const wroteDeal = ['saleStart', 'saleEnd', 'salePrice', 'originalPrice', 'discountLabel'].some(
    (key) => String(patch?.[key] ?? '').trim() !== '',
  )
  if (dealColumnStatus === 'missing' && wroteDeal && !('sale_start' in row)) {
    console.warn('[products] sale_* 列不存在，秒杀信息未保存。先跑 supabase/09-deal.sql。')
  }

  /* Same shape again, for the switch that looks saved but has no column. */
  if (accColumnStatus === 'missing' && !('has_acc' in row) && patch && ('hasAcc' in patch || 'accId' in patch)) {
    console.warn('[products] has_acc / acc_id 列不存在，ACC 开关未保存。先跑 supabase/10-acc.sql。')
  }

  /* 不回传整行：`row` 就是刚发出去的那一行，缓存用它自己更新即可。
   * （`sort_order` 已经在上面的 delete 里摘掉了，所以这里的 patch 一定不会
   * 把位置写回去。） */
  let write = requireClient().from('products').update(row).eq('id', id)
  /* 乐观锁：只有数据库里的 updated_at 仍等于打开编辑器时的值才写。
   * 别人先保存过 → 0 行命中 → 抛 conflict，界面提示刷新。 */
  if (options.expectedUpdatedAt) write = write.eq('updated_at', options.expectedUpdatedAt)
  const { data: written, error } = await write.select('id, updated_at')

  if (error) throw new Error(error.message)
  /* 不管有没有乐观锁，都必须确认数据库真的写到了行。Supabase 对
   * 0 行命中的 UPDATE 不报错，只看 error 会把“没保存”显示成成功。 */
  if (!written || written.length === 0) {
    if (options.expectedUpdatedAt) {
      const conflict = new Error('conflict')
      conflict.code = 'conflict'
      throw conflict
    }
    throw new Error('保存失败：数据库没有确认写入这行商品，请刷新后重试')
  }

  /* 把数据库返回的新 updated_at 一起写回缓存，否则连续保存第二次会被自己
   * 的旧时间戳误判成冲突。 */
  patchCachedRow(id, { ...row, updated_at: written[0]?.updated_at })
  /* Re-derive the order from `orderById`, which only the reorder writers touch.
   * A save never moves the row, so the number here is unchanged — a drag made
   * in another tab arrives through the realtime refetch, not through this call. */
  resort()
  return cache.find((product) => String(product.id) === String(id)) || null
}

/**
 * Write the `specs` column and nothing else.
 *
 * Used by the batch import (/#/admin/products → Import), whose whole promise
 * is that an existing product's name / image / category / badge / hidden /
 * sort_order cannot be touched by a sheet. `updateProduct` rebuilds every
 * column from the cached product, which is right for the editor — the editor
 * IS the source of those fields — and wrong for a merge whose input is only
 * colours and sizes. So the payload here is one column wide, by construction.
 *
 * The local cache is refreshed from the returned row, so the list on screen
 * shows the new chips without a reload.
 */
export async function updateProductSpecs(id, specs) {
  const current = cache.find((product) => String(product.id) === String(id))
  const specOrder = nextSpecOrder(current?.specOrder, current?.specs, specs)
  const { error } = await requireClient()
    .from('products')
    .update({ specs, ...(specOrder && Object.keys(specOrder).length ? { spec_order: specOrder } : {}) })
    .eq('id', id)

  if (error) throw new Error(error.message)

  /* 只回填这两列 —— 导入一次可能改几十件，整行回传会把目录再下载一遍。 */
  patchCachedRow(id, { specs, specOrder })
  notify()
  return cache.find((product) => String(product.id) === String(id)) || null
}

/**
 * Delete for good.
 * Ids are NEVER reassigned — the survivors keep theirs, which is what keeps
 * every code already in the wild valid. The database sequence only ever moves
 * forward, so a deleted id is retired permanently.
 */
export async function deleteProducts(ids) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  if (!list.length) return

  /* 先记下货号：商品删掉之后 asins 还留着就是孤儿行（搜索结果、审计里都会
   * 一直挂着这个货号）。这里顺手把它的 ASIN 行一起删掉。 */
  const drop = new Set(list)
  const skus = cache
    .filter((product) => drop.has(product.id))
    .map((product) => String(product.sku || '').trim())
    .filter(Boolean)

  const client = requireClient()
  const { error } = await client.from('products').delete().in('id', list)
  if (error) throw new Error(error.message)

  if (skus.length) {
    /* 删 ASIN 失败不回滚商品删除：孤儿行之后可以用 audit 清，商品已经删了
     * 不该又冒出来。 */
    await client.from('asins').delete().in('sku', skus)
  }

  cache = cache.filter((product) => !drop.has(product.id))
  for (const id of list) orderById.delete(id)
  notify()
}

/**
 * Show / hide without deleting.
 * A hidden product leaves the storefront but stays in the catalogue, so codes
 * already generated still resolve to a name and an image.
 */
/**
 * 批量开关「节日特选」（`is_holiday`）。
 *
 * 只写这一列：节日是**临时编组**，不该碰分类、标签、价格或秒杀窗口。
 * 节日过后把同一批商品再关掉即可，商品本身的分类原样保留 —— 这正是
 * "不能批量改分类"那个需求的解法。
 */
export async function setProductsHoliday(ids, holiday) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  if (!list.length) return

  const { error } = await requireClient()
    .from('products')
    .update({ is_holiday: Boolean(holiday) })
    .in('id', list)

  if (error) throw new Error(error.message)

  const target = new Set(list)
  cache = cache.map((product) => {
    if (!target.has(product.id)) return product
    if (holiday) return { ...product, isHoliday: true }
    const { isHoliday: _dropped, ...rest } = product
    return rest
  })
  notify()
}

export async function setProductsHidden(ids, hidden) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  if (!list.length) return

  const { error } = await requireClient()
    .from('products')
    .update({ hidden: Boolean(hidden) })
    .in('id', list)

  if (error) throw new Error(error.message)

  const target = new Set(list)
  cache = cache.map((product) => {
    if (!target.has(product.id)) return product
    if (hidden) return { ...product, hidden: true }
    const { hidden: _dropped, ...visible } = product
    return visible
  })
  notify()
}

/**
 * 批量改标签：运营标签（`tag` + `badge_color`）和可选的大促标签
 * （`sub_tag` + `sub_badge_color`）。
 *
 * 为什么不复用 `updateProduct`：它用缓存里的商品重建**整行**，那对编辑器是
 * 正确的（编辑器就是这些字段的主人），对批量是危险的 —— 一次"给十件商品挂
 * Bestseller"不该有机会把秒杀窗口、库存或价格一起写回去（哪怕值一样，
 * 一次网络抖动也会让别的管理员刚改的价格被旧快照覆盖）。
 *
 * 两个字段是**分开的**，而且可以只写其中一个：
 *   `tag`     运营属性（Bestseller / New），前台渲染成线框徽章；
 *   `sub_tag` 大促归属（Black Friday / Cyber Monday），**不上卡片**，只决定
 *             商品进哪个大促专区 Tab（`isCampaignDeal`）。
 * 传 `undefined` = 这次完全不碰那一列 —— 这正是"改运营标签不会清掉大促标签"
 * 的保证，反之亦然。
 *
 * `badge_color` / `sub_badge_color` 都是可选的列（07 / 11-*.sql）：列不存在时
 * 把这一列从 payload 里剔掉再发，宁可只存文字，也不要让整批写失败。
 *
 * @param {string[]} ids
 * @param {{ tag?: string, badgeColor?: string } | undefined} badge 已由 normaliseBadgeDraft 规整
 * @param {{ sub?: { subTag?: string, subBadgeColor?: string } }} [options]
 * @returns {Promise<number>} 实际提交的 id 数
 */
export async function setProductsBadge(ids, badge, { sub } = {}) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  if (!list.length) return 0

  const payload = {}

  /* `badge` 缺席（undefined）= 这次不碰运营标签。传空对象 `{ tag: '' }` 才是
   * "清空运营标签" —— 两者必须能区分，否则批量改大促标会顺手擦掉 Bestseller。 */
  if (badge) {
    const tag = String(badge.tag ?? '').trim()
    payload.tag = tag
    if (badgeColumnAvailable) {
      payload.badge_color = tag ? normaliseBadgeColor(badge.badgeColor) || null : null
    } else if (tag) {
      console.warn('[products] badge_color 列不存在，批量标签只保存了文字。先跑 supabase/07-badge-color.sql。')
    }
  }

  /* 大促标签（`sub_tag`）：只有显式传进来才写。`sub` 缺席 = 完全不碰这一列
   * —— 这是"只改运营标签不会清掉活动名"的保证。 */
  if (sub) {
    if (subBadgeAvailable) {
      const subTag = String(sub.subTag ?? '').trim()
      payload.sub_tag = subTag
      payload.sub_badge_color = subTag ? normaliseBadgeColor(sub.subBadgeColor) || null : null
    } else {
      console.warn(
        '[products] sub_tag / sub_badge_color 列不存在，大促标签未保存。先跑 supabase/11-sub-badge-deal-priority.sql。',
      )
    }
  }

  /* 什么都没给 = 不该发一个空 update（PostgREST 会拒绝空 payload 并报一句与现场
   * 无关的错）。真发生说明调用方忘了传，返回 0 比报错更好定位。 */
  if (!Object.keys(payload).length) return 0

  /* 分批：一次 Select all 很容易超过一百件，单条 update 的 in(...) 会把 id
   * 列表拼进查询串，条数一多就是一次没有上限的请求。
   *
   * **不再 `.select()`**：批量打标签以前会把每件商品修改后的整行都回传一遍
   * （含 `specs` / `variant_images`），300 件就是一次整目录下载。这里改成用
   * 刚发出去的 payload 直接更新缓存 —— 写进去什么，界面上就是什么。 */
  let written = 0
  for (const part of chunk(list, BATCH_CHUNK)) {
    const { error } = await requireClient()
      .from('products')
      .update(payload)
      .in('id', part)

    if (error) throw new Error(error.message)

    for (const id of part) patchCachedRow(id, payload)
    written += part.length
    notify()
  }

  return written
}

/**
 * 批量写秒杀：只写 `sale_start` / `sale_end` / `sale_price` /
 * `original_price` / `discount_label` 五列（以及可选的 `deal_priority`）。
 *
 * 与 `setProductsBadge` 同一个隔离原则：这里的输入只有时间窗和两个价格，
 * 不该有机会把商品名、库存、标签、排序一起写回去。`planDealImport` /
 * `buildDealFromDates` 已经把时间补全成了整天的边界，这里只负责落库。
 *
 * **唯一的例外**：这次写入真的改动了窗口、而商品原来挂着**活动标**
 * （`Black Friday` / `Cyber Monday` / `50% OFF`…）时，`sub_tag` 与
 * `sub_badge_color` 会被一起置空 —— 见 `deal.js` 的 `dropsCampaignTag`。
 * 不清的话，清空秒杀再导新表，货架上显示的还是上一场活动的名字，而表格里
 * 没有"活动标"这一列，运营无从发现。运营自己的标（`NEW` /
 * `Highly Recommend`）不属于活动类，原样保留。
 *
 * `discount_label` 现在会被写入：表格里的「折扣率」比两个价格更权威 ——
 * 尤其是**没有原价**的那种表，除了它没有任何东西能说明便宜了多少。
 * 空值仍然写 null，前台就会退回"从价格算"，算不出来就不显示标签：
 * 一份手工填的文案不该覆盖运营刚改的价格，所以优先级是
 * 「填了就用，没填才算」。
 *
 * `options.priority` 是**可选**的置顶权重：`undefined` = 不动这一列。
 * 0 是有效值（取消置顶），所以不能用 `||` 判断 —— 见 utils/batchOps.js 的
 * `parsePriorityInput`。
 *
 * @param {Array<{ id: string, deal: object|null }>} targets 传 `deal: null` 即清空
 * @param {{ priority?: number }} [options]
 * @returns {Promise<number>} 实际提交的商品数
 */
export async function setProductsDeals(targets, { priority, isCampaign } = {}) {
  const list = (Array.isArray(targets) ? targets : []).filter(
    (t) => t && t.id && (t.deal === null || typeof t.deal === 'object'),
  )
  if (!list.length) return 0

  if (dealColumnStatus === 'missing') {
    /* 与编辑器一致：列没建，宁可整体不写，也不写一个"看起来成功"的半截
     * 秒杀。五个字段一起出，一起进。 */
    throw new Error('sale_* 列不存在，秒杀信息无法写入。先跑 supabase/09-deal.sql。')
  }

  const text = (value) => {
    const t = String(value ?? '').trim()
    return t || null
  }

  const setsPriority =
    priority !== undefined && Number.isFinite(Number(priority))
  const priorityValue = setsPriority ? Math.max(0, Math.trunc(Number(priority))) : 0

  /* 归属：整批同一个值（导入弹窗 / 批量开秒杀里运营选的那一项）。
   * `undefined` = 不动这一列 —— 单独改个价格不该把大促商品打回常规。 */
  const setsCampaign = typeof isCampaign === 'boolean' && campaignColumnAvailable
  const campaignValue = Boolean(isCampaign)

  /* 写入前的商品：清活动标要看它当前挂的是什么、窗口到底有没有变。 */
  const byId = new Map(cache.map((product) => [String(product.id), product]))

  /* 两组分开写。PostgREST 的批量 upsert 要求**同一批对象键完全一致**
   * （PGRST102），所以"要清活动标"的行不能和"不动它"的行混在一批：
   * 前者多出 `sub_tag` / `sub_badge_color` 两个键。分开写也顺带保证
   * 不清的那些行连碰都不碰这两列。 */
  const plainRows = []
  const clearRows = []

  for (const { id, deal } of list) {
    const row = {
      id,
      sale_start: text(deal?.saleStart),
      sale_end: text(deal?.saleEnd),
      sale_price: text(deal?.salePrice),
      original_price: text(deal?.originalPrice),
      /* 表格里的折扣率（已由 normaliseDiscountLabel 规整成 `30% OFF`）；
       * 没有就写 null，前台按价格算。关闭秒杀时自然一起清掉。 */
      discount_label: text(deal?.discountLabel),
    }
    if (setsPriority) row.deal_priority = priorityValue
    if (setsCampaign) row.is_campaign = campaignValue

    /* 秒杀一改（或一清），上一场活动的标就该让位 —— 否则货架上显示的是
     * `Black Friday` 而不是 `Limited Deal`，而导入表格里没有"活动标"这一列，
     * 运营根本无从发现（见 deal.js 的 `dropsCampaignTag`）。只清活动类的
     * 文字，`NEW` / `Highly Recommend` 原样保留；副标签列不存在时整段跳过，
     * 因为那个功能此刻本来就没生效。
     *
     * `sub_tag` 写**空字符串**，不是 null：这一列在 11-*.sql 里是
     * `not null default ''`（14-tag-nulls.sql 才放开），写 null 会让整条 upsert
     * 被数据库拒掉 —— 现象是"点批量清空秒杀 → 报 not-null violation"。
     * 空串在两边都安全：老库（NOT NULL）接受它，新库把它和 null 当同一个意思
     * （`rowToProduct` 里一律 `String(sub_tag ?? '')`）。 */
    if (subBadgeAvailable && dropsCampaignTag(byId.get(String(id)), deal || {})) {
      clearRows.push({ ...row, sub_tag: '', sub_badge_color: null })
    } else {
      plainRows.push(row)
    }
  }

  if (setsPriority && !priorityColumnAvailable) {
    for (const row of [...plainRows, ...clearRows]) delete row.deal_priority
    console.warn(
      '[products] deal_priority 列不存在，置顶未保存。先跑 supabase/11-sub-badge-deal-priority.sql。',
    )
  }

  /* 分批 upsert，**不回传整行**：每批写完就用自己发出去的 `part` 更新缓存。
   * 以前这里挂着 `.select()`，导入 300 行会把 300 行整列（含大 JSON）原样
   * 下载回来 —— 而写进去的值我们本来就有。 */
  const write = async (batch) => {
    let done = 0
    for (const part of chunk(batch, BATCH_CHUNK)) {
      const { error } = await requireClient()
        .from('products')
        .upsert(part, { onConflict: 'id' })

      if (error) throw new Error(error.message)

      for (const row of part) patchCachedRow(row.id, row)
      done += part.length
      notify()
    }
    return done
  }

  /* 先写不动标签的那批，再写要清的 —— 两批互不依赖，顺序只是让"常规写入"
   * 先落地，万一第二批失败，第一批的秒杀已经是新的了。 */
  return (await write(plainRows)) + (await write(clearRows))
}

/**
 * 批量清空秒杀（活动结束后的那一下）。等价于 `setProductsDeals` 写五个
 * null，并把置顶一并归零 —— 一个已经结束的窗口留着权重没有意义。
 *
 * @param {string[]} ids
 * @returns {Promise<number>}
 */
export async function clearProductsDeals(ids) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  if (!list.length) return 0
  return setProductsDeals(
    list.map((id) => ({ id, deal: null })),
    /* `isCampaign: false` 一起清：活动取消了，归属也不该留着 —— 否则编辑器
     * 里还会显示"大促"，而这场活动已经不存在了。 */
    { priority: 0, isCampaign: false },
  )
}

/**
 * 批量改分类 —— 按 id 直接写，不复用 `setProductsCategory(from, to)`。
 *
 * 那个函数按**名字**匹配（重命名用），这里选中的是一批 id，可能横跨好几个
 * 原分类；按名字改会把没勾选的商品一起拖下水。
 *
 * `mode = 'fill'` 只动还没有分类的商品（`Uncategorised`）。一个商品只有一
 * 个 category 列（还有 FK 指向 categories.name），所以"追加"不可能真的变成
 * 两个分类 —— 这里的语义是"补空的"，见 utils/batchOps.js 的 CATEGORY_MODES。
 *
 * 调用方必须先保证分类行存在（`addCategory`），否则 FK 会拒绝更新。
 *
 * @param {string[]} ids
 * @param {string} category 已规范化的分类名（存在于 categories 表）
 * @param {'replace'|'fill'} [mode]
 * @returns {Promise<number>} 实际被改动的商品数
 */
/**
 * 额外分类归属（21-product-categories.sql）。
 *
 * `products.category` 是主分类，这里只维护"另外还属于哪些分类"的行。
 * 传空数组 = 清空额外归属。表不存在时抛错，由调用方 toast 提示跑迁移。
 *
 * @param {string} id 商品 id
 * @param {string[]} categories 额外分类（不含主分类）
 */
export async function setProductExtraCategories(id, categories) {
  const productId = String(id ?? '')
  if (!productId) return

  const list = [...new Set((Array.isArray(categories) ? categories : [])
    .map((name) => String(name ?? '').trim())
    .filter(Boolean))]

  const client = requireClient()

  /* 先写需要的行（upsert 幂等），再删掉多余的行。
   * 之前是"先全删再加"：一旦 insert 因为外键 / 策略失败，商品的分类归属就
   * 被清空了 —— 分类从此没有商品，前台入口也跟着消失。 */
  if (list.length) {
    const { error } = await client
      .from('product_categories')
      .upsert(
        list.map((category) => ({ product_id: productId, category })),
        { onConflict: 'product_id,category' },
      )
    if (error) throw new Error(`额外分类没存上：${error.message}`)
  }

  const keep = new Set(list)
  const { data: existing, error: readError } = await client
    .from('product_categories')
    .select('category')
    .eq('product_id', productId)
  if (readError) throw new Error(`额外分类读取失败：${readError.message}`)

  const stale = (existing || [])
    .map((row) => String(row.category ?? ''))
    .filter((category) => category && !keep.has(category))

  for (const category of stale) {
    const { error } = await client
      .from('product_categories')
      .delete()
      .eq('product_id', productId)
      .eq('category', category)
    if (error) throw new Error(`额外分类移除失败：${error.message}`)
  }

  /* 内存成员表同步：否则同一个会话里再打开编辑器，categories 还是旧的
   * （"我明明加了同时归入，重开就没了"）。 */
  if (list.length) membershipsById.set(productId, [...list])
  else membershipsById.delete(productId)

  /* 缓存：把主分类留下，额外分类换成新的。 */
  cache = cache.map((product) => {
    if (String(product.id) !== productId) return product
    const primary = String(product.category || '').trim()
    const all = [...new Set([primary, ...list].filter(Boolean))]
    if (all.length > 1) return { ...product, categories: all }
    const { categories: _dropped, ...rest } = product
    return rest
  })
  notify()
}

/**
 * 批量追加 / 移除额外分类。不动主分类，只改成员表。
 *
 * @param {string[]} ids
 * @param {string} category
 * @param {'add'|'remove'} action
 */
/**
 * 一次性的数据修复：清空所有"额外分类归属"，只保留主分类。
 *
 * 为什么需要：`21-product-categories.sql` 当年把每件商品的主分类都写进了成员
 * 表。之后改主分类时（修复前）这些行没被清掉，于是留在旧分类里、而且会被
 * 编辑器当成"用户设置的额外分类"原样保留 —— 越改越乱。
 *
 * 这是破坏性操作：所有"同时归入"都会被清空，需要的话重新设置。
 */
export async function clearAllExtraMemberships() {
  const { error } = await requireClient().from('product_categories').delete().not('product_id', 'is', null)
  if (error) throw new Error(error.message)

  membershipsById = new Map()
  cache = cache.map((product) => {
    const { categories: _dropped, ...rest } = product
    return rest
  })
  notify()
}

/**
 * 分类内置顶：写 `products.category_pins[category]`。
 *
 * `weight > 0` = 在该分类置顶（值越大越靠前），`0` = 取消。
 * 只动这一列，**不碰全局 sort_order** —— 这正是"只在某个分类里置顶"的实现方式。
 */
/**
 * 单个商品改品牌。只写 `brand_id` 一列，缓存原地更新。
 *
 * 为什么需要它：库里混着测试品牌，运营要能一件一件纠正；批量版见
 * `setProductsBrand`（后台"批量改品牌"）。
 */
export async function setProductBrand(id, brandId) {
  const value = String(brandId ?? '').trim().toLowerCase()
  if (!value) throw new Error('缺少品牌')
  if (!brandColumnAvailable) {
    throw new Error('品牌存不进去：缺 brand_id 列。先在 Supabase 跑一次 supabase/24-brands.sql。')
  }

  const { error } = await requireClient().from('products').update({ brand_id: value }).eq('id', id)
  if (error) throw new Error(error.message)

  patchCachedRow(id, { brand_id: value })
  notify()
}

/** 批量改品牌：一条 UPDATE + 缓存逐行补丁。 */
/** 批量标记/取消「仅免费合作」。只写一列，不碰规格与 ASIN。 */
/** 批量设置分组（只写 group_name，不动分类/规格/ASIN）。 */
export async function setProductsGroup(ids, group) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean)
  const value = String(group || '').trim()
  if (!list.length) return 0
  const { error } = await requireClient().from('products').update({ group_name: value }).in('id', list)
  if (error) throw new Error(error.message)
  const target = new Set(list)
  cache = cache.map((product) =>
    target.has(String(product.id)) ? { ...product, groupName: value } : product,
  )
  notify()
  return list.length
}

/** 撤销导入：按货号删除本次新建的商品及其 ASIN。 */
export async function deleteProductsBySkus(skus) {
  const list = (Array.isArray(skus) ? skus : [skus]).map(String).filter(Boolean)
  if (!list.length) return 0
  const client = requireClient()
  const { data, error } = await client.from('products').select('id').in('sku', list)
  if (error) throw new Error(error.message)
  const ids = (data || []).map((row) => row.id)
  if (ids.length) {
    const { error: deleteError } = await client.from('products').delete().in('id', ids)
    if (deleteError) throw new Error(deleteError.message)
  }
  const { error: asinError } = await client.from('asins').delete().in('sku', list)
  if (asinError) throw new Error(asinError.message)
  await loadProducts({ silent: true, light: true }).catch(() => {})
  notify()
  return ids.length
}

/** 撤销辅助：读取商品的当前 sort_order。 */
export async function loadProductSortOrders(ids) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  if (!list.length) return []
  const { data, error } = await requireClient().from('products').select('id, sort_order').in('id', list)
  if (error) throw new Error(error.message)
  return data || []
}

/** 撤销辅助：完整商品行快照（含 variant_images）。 */
export async function loadFullProductRows(ids) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  if (!list.length) return []
  const { data, error } = await requireClient().from('products').select('*').in('id', list)
  if (error) throw new Error(error.message)
  return data || []
}

/** 撤销辅助：恢复完整商品行（按 id upsert）。 */
export async function restoreProductRows(rows) {
  const list = Array.isArray(rows) ? rows : []
  if (!list.length) return
  const { error } = await requireClient().from('products').upsert(list)
  if (error) throw new Error(error.message)
  await loadProducts({ silent: true, light: true }).catch(() => {})
  notify()
}

/** 撤销辅助：ASIN 行快照。 */
export async function loadAsinRows(skus) {
  const list = (Array.isArray(skus) ? skus : [skus]).filter(Boolean)
  if (!list.length) return []
  const { data, error } = await requireClient().from('asins').select('*').in('sku', list)
  if (error) throw new Error(error.message)
  return data || []
}

/** 撤销辅助：恢复 ASIN 行（按 sku upsert / 还原）。 */
export async function restoreAsinRows(rows, removeSkus = []) {
  const client = requireClient()
  if (removeSkus.length) {
    const { error } = await client.from('asins').delete().in('sku', removeSkus)
    if (error) throw new Error(error.message)
  }
  if (rows.length) {
    const { error } = await client.from('asins').upsert(rows)
    if (error) throw new Error(error.message)
  }
  await loadAsins({ silent: true, skus: rows.map((row) => row.sku) }).catch(() => {})
  notify()
}

/** 撤销辅助：ASIN 整行替换。 */
export async function replaceAsinVariants(sku, variants) {
  const { error } = await requireClient()
    .from('asins')
    .upsert({ sku, variants: variants || {} }, { onConflict: 'sku' })
  if (error) throw new Error(error.message)
}

/** 撤销：把批量操作前记录的字段值写回商品，然后刷新目录。 */
export async function restoreProductFields(patches) {
  const client = requireClient()
  const list = (Array.isArray(patches) ? patches : []).filter((patch) => patch?.id && patch?.fields)
  /* 品牌排序一次会改几百行，逐行串行撤销要十来秒、用户以为没生效；
   * 分块并行写，既快又不会一次打太多请求。 */
  const CHUNK = 40
  for (let start = 0; start < list.length; start += CHUNK) {
    const slice = list.slice(start, start + CHUNK)
    const results = await Promise.all(
      slice.map((patch) => client.from('products').update(patch.fields).eq('id', patch.id)),
    )
    const failed = results.find((result) => result.error)
    if (failed) throw new Error(failed.error.message)
  }
  await loadProducts({ silent: true, light: true }).catch(() => {})
  notify()
}

export async function setProductsFreeOnly(ids, value = true) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean)
  if (!list.length) return 0
  const flag = Boolean(value)
  const { error } = await requireClient().from('products').update({ free_only: flag }).in('id', list)
  if (error) throw new Error(error.message)
  const target = new Set(list)
  cache = cache.map((product) =>
    target.has(String(product.id)) ? { ...product, freeOnly: flag } : product,
  )
  notify()
  return list.length
}

export async function setProductsBrand(ids, brandId) {
  const list = (Array.isArray(ids) ? ids : []).filter(Boolean)
  if (!list.length) return 0
  const value = String(brandId ?? '').trim().toLowerCase()
  if (!value) throw new Error('缺少品牌')
  if (!brandColumnAvailable) {
    throw new Error('品牌存不进去：缺 brand_id 列。先在 Supabase 跑一次 supabase/24-brands.sql。')
  }

  const { error } = await requireClient().from('products').update({ brand_id: value }).in('id', list)
  if (error) throw new Error(error.message)

  for (const id of list) patchCachedRow(id, { brand_id: value })
  notify()
  return list.length
}

/** 品牌列是否可用（后台在没跑迁移时要给出提示，而不是静默失败）。 */
export function getBrandColumnStatus() {
  return brandColumnStatus
}

export async function setProductCategoryPin(id, category, weight) {
  const name = String(category || '').trim()
  if (!name) throw new Error('缺少分类名')

  const product = cache.find((item) => String(item.id) === String(id))
  const pins = { ...(product?.categoryPins || {}) }
  const value = Math.max(0, Math.trunc(Number(weight) || 0))
  if (value > 0) pins[name] = value
  else delete pins[name]

  const client = requireClient()
  const query = client.from('products').update({ category_pins: pins }).eq('id', id)
  const { error } = await query
  if (error) {
    throw new Error(
      /category_pins/.test(error.message)
        ? '分类置顶存不进去：缺 category_pins 列。先在 Supabase 跑一次 supabase/23-category-pins.sql。'
        : error.message,
    )
  }

  patchCachedRow(id, { category_pins: pins })
  notify()
  return pins
}

/** 重新读一件商品的「同时归入」分类（缓存可能缺这一列）。 */
export async function loadProductExtras(productId) {
  const id = String(productId ?? '')
  if (!id || !isConfigured) return []
  try {
    const { data, error } = await requireClient()
      .from('product_categories')
      .select('category')
      .eq('product_id', id)
    if (error) return []
    const list = (data || []).map((row) => String(row.category || '').trim()).filter(Boolean)
    membershipsById.set(id, list)
    cache = cache.map((product) => (String(product.id) === id ? withMemberships(product) : product))
    notify()
    return list
  } catch {
    return []
  }
}

export async function setProductsExtraCategory(ids, category, action = 'add') {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  const name = String(category ?? '').trim()
  if (!list.length || !name) return 0

  const client = requireClient()

  if (action === 'remove') {
    const { data: removed, error } = await client
      .from('product_categories')
      .delete()
      .in('product_id', list)
      .eq('category', name)
      .select('product_id')
    if (error) throw new Error(error.message)

    const target = new Set(list)
  await refreshMembershipCache()
    notify()
    return Array.isArray(removed) ? removed.length : 0
  }

  /* add：先查出已经存在的，只插缺的那些 —— 这样返回值是"真正新增"的件数，
   * 重复点击不会再报"成功 N 件"但其实一件没变。 */
  const { data: existing, error: readError } = await client
    .from('product_categories')
    .select('product_id')
    .eq('category', name)
    .in('product_id', list)
  if (readError) throw new Error(readError.message)

  const already = new Set((existing || []).map((row) => String(row.product_id)))
  const missing = list.filter((id) => !already.has(String(id)))

  /* 已经存在、但可能是"历史回填行"（创建时间和主分类回填同一批，读路径会
   * 把它当回填忽略掉）。运营这次明确要"同时归入"，就把这些行的 created_at
   * 刷成现在，让它变成真正的额外分类 —— 否则会出现"提示没有改动，但商品
   * 的额外分类里也看不到"的死角。
   * 主分类与目标分类相同时跳过（那不是额外分类）。 */
  let promoted = 0
  if (already.size) {
    const { data: mains } = await client
      .from('products')
      .select('id, category')
      .in('id', [...already])

    const primary = new Map((mains || []).map((row) => [String(row.id), String(row.category || '')]))
    const promoteIds = [...already].filter((id) => primary.get(id) !== name)

    if (promoteIds.length) {
      const { data: touched, error: promoteError } = await client
        .from('product_categories')
        .update({ created_at: new Date().toISOString() })
        .eq('category', name)
        .in('product_id', promoteIds)
        .select('product_id')
      if (!promoteError && Array.isArray(touched)) promoted = touched.length
    }
  }

  if (!missing.length && !promoted) return 0

  const { error } = await client
    .from('product_categories')
    .insert(missing.map((id) => ({ product_id: String(id), category: name })))
  if (error) {
    /* 主键冲突 = 已经有了，视作成功 */
    if (!/duplicate key|unique constraint/i.test(error.message)) {
      throw new Error(error.message)
    }
  }

  const target = new Set(list)
  await refreshMembershipCache()
  notify()
  return missing.length
}

export async function setProductsCategoryByIds(ids, category, mode = 'replace') {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
  const name = String(category ?? '').trim()
  if (!list.length || !name) return 0

  let changed = 0

  for (const part of chunk(list, BATCH_CHUNK)) {
    let query = requireClient().from('products').update({ category: name }).in('id', part)
    if (mode === 'fill') {
      /* 只补空：`Uncategorised` 是 schema 的默认值，所以"没有分类"在库里
       * 就是这一个字符串（外加理论上可能的 null）。 */
      query = query.or(`category.is.null,category.eq.${UNCATEGORISED}`)
    }

    /* 不回传整行：分类只改一列，缓存里也只改这一列。`fill` 模式命中哪些行
     * 由本地目录决定（服务器那条 `or` 过滤的是同样的条件），所以"改了几件"
     * 这个数字仍然准确。 */
    const targets =
      mode === 'fill'
        ? part.filter((id) => {
            const product = cache.find((item) => String(item.id) === String(id))
            return !product?.category || product.category === UNCATEGORISED
          })
        : part

    /* 改主分类之前，先记下每件商品原来的分类 —— 改完要把"原分类"那条成员行
     * 删掉。否则它仍留在 product_categories 里，前台按分类筛选（任一命中）就
     * 还会在旧分类下出现，看起来像"批量改分类没生效"。 */
    const before = new Map()
    for (const id of targets) {
      const product = cache.find((item) => String(item.id) === String(id))
      const previous = String(product?.category || '').trim()
      if (previous && previous !== name) before.set(String(id), previous)
    }

    const { error } = await query
    if (error) throw new Error(error.message)

    for (const id of targets) patchCachedRow(id, { category: name })
    changed += targets.length

    /* 按"旧分类"分组删除成员行（每组一条 SQL）。表不存在时静默跳过。 */
    const grouped = new Map()
    for (const [id, previous] of before) {
      if (!grouped.has(previous)) grouped.set(previous, [])
      grouped.get(previous).push(id)
    }
    for (const [previous, ids] of grouped) {
      try {
        await requireClient()
          .from('product_categories')
          .delete()
          .in('product_id', ids)
          .eq('category', previous)
      } catch {
        /* 迁移没跑：没有成员表，忽略 */
      }
    }

    notify()
  }

  return changed
}

/**
 * Move a category's products to another name.
 * Used by rename and by delete-category; both need the products re-pointed
 * before the old category row can go.
 */
export async function setProductsCategory(from, to) {
  if (!from || !to || from === to) return 0

  const affected = cache.filter((product) => product.category === from)
  if (!affected.length) return 0

  const { error } = await requireClient()
    .from('products')
    .update({ category: to })
    .eq('category', from)

  if (error) throw new Error(error.message)

  cache = cache.map((product) =>
    product.category === from ? { ...product, category: to } : product,
  )
  notify()
  return affected.length
}

/**
 * Swap a product with its neighbour by swapping their sort_order values.
 * Two updates, no reindex — a full reindex would touch every row and fire a
 * realtime storm for a one-slot move.
 */
export async function moveProduct(id, direction) {
  const list = [...cache].sort(
    (a, b) => (orderById.get(a.id) ?? 0) - (orderById.get(b.id) ?? 0),
  )
  const index = list.findIndex((product) => product.id === id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= list.length) return

  const a = list[index]
  const b = list[target]
  const aOrder = orderById.get(a.id) ?? index
  const bOrder = orderById.get(b.id) ?? target

  const client = requireClient()
  const [first, second] = await Promise.all([
    client.from('products').update({ sort_order: bOrder }).eq('id', a.id),
    client.from('products').update({ sort_order: aOrder }).eq('id', b.id),
  ])

  const failure = first.error || second.error
  if (failure) throw new Error(failure.message)

  /* The local order changes here — anything read before this line describes the
   * previous arrangement. See `orderEpoch`. */
  orderEpoch++
  orderById.set(a.id, bOrder)
  orderById.set(b.id, aOrder)

  resort()
}

/* ── reordering to the ends ────────────────────────────────────────────────
 *
 * `sort_order` is dense today (0..194, no gaps), which is exactly why a drag
 * would be expensive: landing a row at slot 3 means rewriting the ~190 rows
 * between. "Send to top" avoids that entirely — it writes ONE number, `min - 1`,
 * and every other row keeps its own.
 *
 * The numbers drift (tops go -1, -2, -3 …). That is harmless: the only consumer
 * is `order by sort_order`, and nothing asserts density. If the drift ever gets
 * ugly, a single renumber pass fixes it — but that is a maintenance chore, not
 * a correctness requirement.
 *
 * One write also means one chance to fail. A partial failure is impossible:
 * either the row moved or it did not, and the UI says which.
 */

/** Re-sort the cache the way the query would, then wake the subscribers. */
function resort() {
  cache = [...cache].sort((x, y) => {
    const diff = (orderById.get(x.id) ?? 0) - (orderById.get(y.id) ?? 0)
    return diff !== 0 ? diff : x.id.localeCompare(y.id)
  })
  notify()
}

/** Current extremes of sort_order across the catalogue. */
function orderRange() {
  let min = Infinity
  let max = -Infinity
  for (const product of cache) {
    const value = orderById.get(product.id) ?? 0
    if (value < min) min = value
    if (value > max) max = value
  }
  return Number.isFinite(min) ? { min, max } : { min: 0, max: 0 }
}

/**
 * Move one product to the very front (`edge = 'top'`) or the very back.
 * A no-op when it is already there — otherwise every click would nudge the
 * number and the ordering would drift for no reason.
 */
export async function moveProductToEdge(id, edge) {
  const { min, max } = orderRange()
  const current = orderById.get(id)
  if (current === undefined) return

  const target = edge === 'top' ? min - 1 : max + 1
  if (edge === 'top' ? current === min : current === max) return

  const client = requireClient()
  const { error } = await client.from('products').update({ sort_order: target }).eq('id', id)
  if (error) throw new Error(error.message)

  orderEpoch++
  orderById.set(id, target)
  resort()
}

/**
 * Same, for a multi-selection. The block keeps its internal order — selecting
 * five rows and hitting "to top" gives you those five, in the order they were
 * already in, at the front. Otherwise a multi-select would silently shuffle.
 *
 * This one is genuinely N writes, because each row needs its own number. It is
 * bounded by the selection size (a handful), not by the catalogue.
 */
export async function moveProductsToEdge(ids, edge) {
  const known = (ids || []).filter((id) => orderById.has(id))
  if (known.length === 0) return 0

  const { min, max } = orderRange()
  const ordered = [...known].sort((a, b) => (orderById.get(a) ?? 0) - (orderById.get(b) ?? 0))

  const client = requireClient()
  const results = await Promise.all(
    ordered.map((id, index) =>
      client
        .from('products')
        .update({ sort_order: edge === 'top' ? min - ordered.length + index : max + 1 + index })
        .eq('id', id),
    ),
  )

  let moved = 0
  orderEpoch++
  ordered.forEach((id, index) => {
    if (results[index].error) return
    orderById.set(id, edge === 'top' ? min - ordered.length + index : max + 1 + index)
    moved++
  })
  resort()

  if (moved !== ordered.length) {
    throw new Error(
      `${ordered.length - moved} of ${ordered.length} could not be moved — refresh and try again`,
    )
  }
  return moved
}

/**
 * Drag-and-drop reorder: one RPC, one transaction, whole catalogue at once.
 *
 * The client sends the complete ordered id list and `reorder_products` writes
 * `sort_order = index` for every row in a single statement. That is the whole
 * point of the function — a drag that moves row 190 to slot 3 changes ~187
 * numbers, and doing that as 187 HTTP requests has no transaction around it:
 * a failure halfway leaves the catalogue in an order nobody chose.
 *
 * The local order is applied *before* the round trip. Dragging is a direct
 * manipulation gesture; waiting 200ms and then snapping the row back to where
 * it started reads as "the drag failed". If the RPC does fail, we refetch —
 * the server's order is the truth and it is one request away.
 *
 * `p_ids` must be the FULL catalogue. The SQL function rejects anything else,
 * and the UI only enables dragging when no filter is active.
 */
export async function reorderProducts(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 0

  /* First bump, before the optimistic apply: a refetch already in flight was
   * reading the pre-drag order and must not land on top of this one. */
  orderEpoch++

  const previous = new Map(orderById)
  ids.forEach((id, index) => orderById.set(id, index))
  resort()

  const client = requireClient()
  const { data, error } = await client.rpc('reorder_products', { p_ids: ids })

  if (error) {
    // Put the old numbers back before refetching, so a failed drag does not
    // leave the optimistic order on screen while the network request is in
    // flight for the recovery reload.
    orderById.clear()
    previous.forEach((value, id) => orderById.set(id, value))
    orderEpoch++
    resort()
    loadProducts().catch(() => {})
    throw new Error(error.message)
  }

  /* Second bump, after the commit. A read that started while the RPC was in
   * flight matches the first bump's epoch but may have sampled the table before
   * the transaction committed — this is the one window the first bump cannot
   * cover, and covering it is the whole point: otherwise that read lands
   * afterwards and the list jumps back to the pre-drag order. */
  orderEpoch++

  return data ?? ids.length
}

/**
 * Test-only seam.
 * The pure codec tests need to swap the catalogue (reorder it, delete from it)
 * to prove that v3/v4 survive catalogue edits. There is no localStorage to
 * write any more, so they write the cache directly. Never call this from app
 * code — every real read goes through `loadProducts`.
 */
export function __setCatalogueForTests(list) {
  cache = (list || []).map((product, index) => normalizeProduct(product, index))
  orderById.clear()
  cache.forEach((product, index) => orderById.set(product.id, index))
  notify()
}

/** Used by the developer console surface. */
export async function refresh() {
  await loadProducts()
  return cache
}

/* ── first-paint cache (sessionStorage) ─────────────────────────────────────
 *
 * A creator on a slow phone waits 2-6 s for a 39 kB gzip answer plus the round
 * trip. She usually opens the link twice (her phone, then again while picking),
 * and every one of those visits paid the full price for data that had not
 * changed in between.
 *
 * So the last catalogue is kept in sessionStorage and painted immediately, then
 * replaced by the real fetch in the background. sessionStorage rather than
 * localStorage on purpose: the copy dies with the tab, so a stale catalogue can
 * never outlive the session that produced it. The trade is explicit — for the
 * few hundred milliseconds until the fetch lands, a product deleted since the
 * last visit is still on screen. `reconcileLines` then drops any cart line that
 * no longer exists, exactly as it does for a live deletion.
 *
 * Raw rows, not mapped products: hydration runs the same `rowToProduct` the
 * network path runs, so there is only one mapping implementation to keep true.
 */
const CACHE_KEY = 'mako_catalogue_v1'
const CACHE_TTL_MS = 12 * 60 * 60 * 1000

function persistCatalogue(rows) {
  if (typeof window === 'undefined' || !rows?.length) return
  const write = () => {
    try {
      window.sessionStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ v: 1, at: Date.now(), rows }),
      )
    } catch {
      /* Quota or private mode — the next visit just waits like before. */
    }
  }
  /* Stringifying 258 kB costs ~10 ms; never spend that on the frame that is
   * already showing the grid. */
  if (typeof requestIdleCallback === 'function') requestIdleCallback(write, { timeout: 3000 })
  else setTimeout(write, 1200)
}

/** Cached rows, or null when there is nothing usable. Never throws. */
function readCatalogueCache() {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.rows) || !parsed.rows.length) return null
    if (Date.now() - Number(parsed.at || 0) > CACHE_TTL_MS) return null
    return parsed.rows
  } catch {
    return null
  }
}

/* Runs once, at import. Doing it here rather than in an effect means the very
 * first render already has the catalogue — no skeleton on a warm visit. */
if (isConfigured) {
  const seeded = readCatalogueCache()
  if (seeded) {
    const rows = sortRows(seeded)
    cache = rows.map(rowToProduct)
    orderById.clear()
    for (const row of rows) orderById.set(row.id, row.sort_order ?? 0)
    status = 'ready'
  }
}

/* ── 前台：索引 + 内容分页 ──────────────────────────────────────────────
 *
 * 1200 件商品时，"打开网页就拉全量（含 variant_images）"是一次几 MB 的下载。
 * 这里把前台拆成两层：
 *
 *   1. **索引**（`loadCatalogueIndex`）：每件一行、只带"筛选用得到"的列
 *      （分类/标签/秒杀时间/隐藏/推荐位/specs），用来算分类计数、SALE 专区、
 *      搜索与排序。1200 行 × 约 100B，gzip 后只有几十 KB。
 *   2. **内容页**（`loadCataloguePage`）：只拉当前要显示的 60 件**整行**
 *      （含 variant_images），"Load more" 再拉下一页。卡片换图的体验不变。
 *
 * 两个缓存都按"品牌集合"分区：?brand=fs 与 ?brand=all 互不影响，来回切品牌
 * 不会重复下载；切回已经看过的品牌时直接命中缓存。
 */

/* 索引需要的列：筛选用得到 + 卡片灰态要用到的（不含 image/variant_images） */
const INDEX_COLUMNS = [
  'id',
  'sku',
  'name',
  'category',
  'group_name',
  'free_only',
  'specs',
  'hidden',
  'tag',
  'brand_id',
  'sort_order',
  'brand_sort',
  'category_pins',
]

const indexCache = new Map() // brandKey → 产品数组（轻）
const rowCache = new Map() // id → 整行产品

function brandKeyOf(brands) {
  const ids = Array.isArray(brands) ? brands.filter(Boolean).map((id) => String(id).trim()) : []
  if (!ids.length) return 'all'
  return [...new Set(ids)].sort().join(',')
}

/* 索引列不是全部可选列：缺列（老库）时逐列回退一次即可，不必进 OPTIONAL_COLUMNS
 * 那套探测流程 —— 这里缺的无非是 deal/teaser 等本来就要降级的列。 */
function indexColumnsFor() {
  const extra = ['is_holiday', 'is_teaser', 'is_campaign', 'sale_start', 'sale_end', 'sale_price', 'original_price', 'discount_label', 'deal_priority'].filter(
    (column) => !missingColumns.has(column),
  )
  return extra.length ? `${INDEX_COLUMNS.join(', ')}, ${extra.join(', ')}` : INDEX_COLUMNS.join(', ')
}

/**
 * 拉"索引"：当前品牌范围内所有商品的轻量行。
 *
 * @param {{ brands?: string[], force?: boolean }} [options]
 * @returns {Promise<Array>} 轻量商品（含 categories 成员关系，供分类计数）
 */
export async function loadCatalogueIndex({ brands, force = false } = {}) {
  const key = brandKeyOf(brands)
  if (!force && indexCache.has(key)) return indexCache.get(key)
  if (!isConfigured) return cache

  await loadCategoryMembers()

  const ids = Array.isArray(brands) ? brands.filter(Boolean) : []

  /* 分页读：PostgREST 单次最多 1000 行，全品牌视图会超过这个数。 */
  const rows = []
  for (let page = 0; ; page += 1) {
    const from = page * PAGE_ROWS
    let query = requireClient()
      .from('products')
      .select(indexColumnsFor())
      .range(from, from + PAGE_ROWS - 1)
    /* 单品牌：以后台的品牌内拖拽序为准（brand_sort），再退回全局序。 */
    if (ids.length === 1) query = query.order('brand_sort', { ascending: true })
    query = query.order('sort_order', { ascending: true }).order('id', { ascending: true })

    if (ids.length) query = query.in('brand_id', ids)

    const { data, error } = await query
    if (error) throw new Error(error.message)

    rows.push(...(data || []))
    if (!data || data.length < PAGE_ROWS) break
  }

  let mapped = rows.map((row) =>
    withMemberships({ ...rowToProduct(row), brandSort: Number(row.brand_sort) || 0 }),
  )

  /* 合并页：按 URL 里的品牌顺序分块，每块内部用该品牌自己的 brand_sort（后台拖拽序）。
   * 单品牌不走这里 —— SQL 已经按 brand_sort 排好。 */
  if (ids.length > 1) {
    const brandOrderRank = new Map(ids.map((id, index) => [String(id), index]))
    mapped = mapped.slice().sort((a, b) => {
      const rankA = brandOrderRank.get(String(a.brandId)) ?? ids.length
      const rankB = brandOrderRank.get(String(b.brandId)) ?? ids.length
      if (rankA !== rankB) return rankA - rankB
      return (Number(a.brandSort) || 0) - (Number(b.brandSort) || 0)
    })
  }
  /* 同一件商品只保留一次：分页加载与实时更新并发时可能重复并入。 */
  const seenIds = new Set()
  mapped = mapped.filter((product) => {
    const id = String(product.id)
    if (seenIds.has(id)) return false
    seenIds.add(id)
    return true
  })

  indexCache.set(key, mapped)
  return mapped
}

export async function loadProductRows(ids) {
  const wanted = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean)
  if (!wanted.length || !isConfigured) return []

  const missing = wanted.filter((id) => !rowCache.has(id))
  if (missing.length) {
    const { data, error } = await requireClient()
      .from('products')
      .select(selectColumns())
      .in('id', missing)
    if (error) throw new Error(error.message)

    for (const row of data || []) {
      const product = withMemberships(rowToProduct(row))
      rowCache.set(String(product.id), product)
    }
  }

  return wanted.map((id) => rowCache.get(id)).filter(Boolean)
}

/** 实时更新后只清掉受影响的整行缓存，下一次 loadProductRows 会重新取。 */
export function invalidateProductRows(ids) {
  for (const id of Array.isArray(ids) ? ids : [ids]) rowCache.delete(String(id))
}

/** 清空前台分页缓存（品牌切换 / 手动刷新时用） */
export function clearCatalogueCaches() {
  indexCache.clear()
  rowCache.clear()
}

/* ── 后台：品牌专属目录（与全局缓存分离）────────────────────────────────
 *
 * 为什么必须分开：全局 `cache` 同时服务「解码查单」—— 码里只有商品 id，解码
 * 需要全部商品。品牌页如果复用全局缓存并把内容换成"只有 ccb 的商品"，查单页
 * 会立刻解不出其他品牌的码。
 *
 * 所以品牌目录单独存一份：`brandCaches: Map<brandId, rows>`，请求层就带
 * `brand_id = 当前品牌`，不再拉全量再前端筛。
 */

const brandCaches = new Map()

/** 读品牌目录缓存（没有就是空数组） */
export function getBrandCatalogue(brandId) {
  return brandCaches.get(String(brandId)) || []
}

/**
 * 拉某个品牌的商品（SQL 过滤）。
 *
 * @param {string} brandId
 * @param {{ silent?: boolean }} [options]
 */
export async function loadBrandCatalogue(brandId, { silent = false } = {}) {
  const id = String(brandId || '').trim()
  if (!id) return []
  if (!isConfigured) return brandCaches.get(id) || []

  await loadCategoryMembers()

  const { data, error } = await requireClient()
    .from('products')
    .select(selectColumns())
    .eq('brand_id', id)
    .order('brand_sort', { ascending: true })
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })

  if (error) throw new Error(error.message)

  const rows = (data || []).map((row) =>
    withMemberships({ ...rowToProduct(row), brandSort: Number(row.brand_sort) || 0 }),
  )
  brandCaches.set(id, rows)
  /* 不做全局 notify：这不是全量目录，别让查单/总览误以为目录变了。 */
  if (!silent) notifyBrand()
  return rows
}

const brandListeners = new Set()

function notifyBrand() {
  for (const listener of brandListeners) listener()
}

export function subscribeBrandCatalogue(listener) {
  brandListeners.add(listener)
  return () => brandListeners.delete(listener)
}

/** 丢弃某个品牌的缓存（品牌切换/手动刷新时用） */
export function invalidateBrandCatalogue(brandId) {
  brandCaches.delete(String(brandId))
}

/**
 * 品牌内拖拽排序：只写这些商品的 `brand_sort`（1,2,3…）。
 *
 * 为什么不用 sort_order：那是全集团货架的顺序。品牌内拖动如果改它，别的品牌的
 * 相对顺序也会跟着变 —— 这正是 `brand_sort` 存在的理由。
 */
/** 只改一件商品的 brand_sort（置顶/移到底用它，避免整表重写）。 */
export async function setBrandSort(productId, value) {
  const id = String(productId ?? '')
  const next = Math.trunc(Number(value))
  if (!id || !isConfigured) return 0

  const { error } = await requireClient().from('products').update({ brand_sort: next }).eq('id', id)
  if (error) throw new Error(error.message)

  cache = cache.map((product) => (String(product.id) === id ? { ...product, brandSort: next } : product))
  for (const [key, rows] of brandCaches.entries()) {
    brandCaches.set(
      key,
      rows.map((product) => (String(product.id) === id ? { ...product, brandSort: next } : product)),
    )
  }
  notify()
  notifyBrand()
  return 1
}

/**
 * 把一件商品挪到品牌内最前/最后，并重排整个品牌的 brand_sort。
 *
 * 只改一行会留下并列值（多个 -1），排序就变成"看 id 顺序"，
 * 表现就是"置顶了但没排到第一"。整体重排后 brand_sort 永远是 1..n。
 */
export async function pinBrandProduct(brandId, productId, edge = 'top') {
  const id = String(productId ?? '')
  const brand = String(brandId ?? '').trim()
  if (!id || !brand || !isConfigured) return 0

  const { data, error } = await requireClient()
    .from('products')
    .select('id')
    .eq('brand_id', brand)
    .order('brand_sort', { ascending: true })
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
  if (error) throw new Error(error.message)

  const ids = (data || []).map((row) => String(row.id)).filter((item) => item !== id)
  const nextIds = edge === 'top' ? [id, ...ids] : [...ids, id]
  return reorderBrandProducts(nextIds)
}

export async function reorderBrandProducts(ids) {
  const list = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean)
  if (!list.length) return 0
  if (!isConfigured) return 0

  const client = requireClient()
  /* 逐行 update：PostgREST 没有批量 CASE WHEN，品牌内一次最多几十行。 */
  /* 乐观更新：先把内存里的顺序改成拖拽后的顺序，界面立刻换位；
   * 写库失败再重新拉一次品牌目录回滚。 */
  const rank = new Map(list.map((id, index) => [String(id), index + 1]))
  const optimistic = (products) => {
    const ranked = []
    const rest = []
    for (const product of products) {
      const value = rank.get(String(product.id))
      if (value) ranked.push({ ...product, brandSort: value })
      else rest.push(product)
    }
    ranked.sort((a, b) => a.brandSort - b.brandSort)
    return [...ranked, ...rest]
  }

  /* 只写真正变了的行：拖一次如果顺序没变（比如拖回原位），
   * 以前会把整个品牌重写一遍，白白烧磁盘 IO。
   * 必须在乐观更新之前取原始 rank，否则拿到的已经是目标值，changed 永远为空。 */
  const currentRank = new Map()
  for (const rows of [...brandCaches.values(), cache]) {
    for (const product of rows) {
      const id = String(product.id)
      if (!currentRank.has(id)) currentRank.set(id, Number(product.brandSort) || 0)
    }
  }
  for (const [key, rows] of brandCaches.entries()) {
    brandCaches.set(key, optimistic(rows))
  }
  notifyBrand()

  const changed = []
  list.forEach((id, index) => {
    const target = index + 1
    if (currentRank.get(String(id)) !== target) changed.push({ id, target })
  })
  if (!changed.length) return 0

  const CHUNK = 100
  for (let start = 0; start < changed.length; start += CHUNK) {
    const slice = changed.slice(start, start + CHUNK)
    await Promise.all(
      slice.map(async ({ id, target }) => {
        const { error } = await client.from('products').update({ brand_sort: target }).eq('id', id)
        if (error) throw new Error(error.message)
      }),
    )
  }

  /* 本地缓存同步 brandSort：只写库不更新缓存的话，界面顺序要等下次刷新才变，
   * 看起来就像"拖了没反应"。 */

  /* 拖完再拉一次该品牌：并发编辑时数据库才是真相，顺带修正极端情况下
   * 被"跳过未变化行"漏掉的那一行。只读一次，失败不影响界面。 */
  const refreshBrandAfterReorder = async () => {
    const first = list[0]
    const brand = [...brandCaches.values()]
      .flat()
      .find((product) => String(product.id) === String(first))?.brandId
    if (!brand) return
    try {
      await loadBrandCatalogue(brand, { silent: true })
    } catch {
      /* 读失败就保持乐观顺序，下次刷新会自愈。 */
    }
  }
  refreshBrandAfterReorder()

  /* 品牌控制台用的是独立缓存（brandCaches），两处都要跟着改，否则要等刷新。 */
  const applyRank = (products) =>
    products.map((product) =>
      rank.has(String(product.id)) ? { ...product, brandSort: rank.get(String(product.id)) } : product,
    )

  cache = applyRank(cache)
  for (const [key, rows] of brandCaches.entries()) {
    brandCaches.set(key, applyRank(rows))
  }

  notify()
  notifyBrand()
  return list.length
}

/**
 * 品牌大厅用的小统计：每个品牌的商品数 + 最近一次更新时间。
 *
 * 只查两列（brand_id / updated_at），1200 行的开销约 30KB；比拉整本目录便宜
 * 两个数量级，也不会碰到 variant_images 这种大列。
 *
 * @returns {Promise<Record<string, { count: number, updatedAt: number }>>}
 */
export async function loadBrandStats() {
  if (!isConfigured) return {}

  /* 只查计数 + 最近更新时间：不再把整张 products 表拉下来自己数。
   * 20 万商品时这是 9 个很小的请求，而不是 200 次分页。 */
  const { data: brands, error: brandError } = await requireClient().from('brands').select('id')
  if (brandError) return {}

  const stats = {}
  await Promise.all(
    (brands || []).map(async (row) => {
      const id = String(row.id || '').trim()
      if (!id) return
      const [countResult, visibleResult, latestResult] = await Promise.all([
        requireClient()
          .from('products')
          .select('*', { count: 'exact', head: true })
          .eq('brand_id', id),
        requireClient()
          .from('products')
          .select('*', { count: 'exact', head: true })
          .eq('brand_id', id)
          .eq('hidden', false),
        requireClient()
          .from('products')
          .select('updated_at')
          .eq('brand_id', id)
          .order('updated_at', { ascending: false })
          .limit(1),
      ])
      stats[id] = {
        count: countResult.count ?? 0,
        visibleCount: visibleResult.count ?? 0,
        updatedAt: Date.parse(latestResult.data?.[0]?.updated_at) || 0,
      }
    }),
  )
  return stats
}
