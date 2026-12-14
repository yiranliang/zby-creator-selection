/**
 * 站点级设置（settings 表）
 * ═════════════════════
 *
 * 现在只有一项：前台 ⚡ 秒杀专区的展示名（`deals_tab_label`）。
 *
 * 为什么是数据库而不是 localStorage
 * ──────────────────────────────
 * 这个字符串是**给红人看的**。运营在黑五期间把 Tab 改成「Black Friday Deals」，
 * 红人手机上必须跟着变 —— 那不可能靠运营自己浏览器里的 localStorage。
 * 写死成常量则要发一次版才能改名，也不叫"可配置"。
 *
 * 读是全公开的（settings_read 策略 `using (true)`），写只有 admin。没有这一行、
 * 或者 `12-settings.sql` 还没跑时，全部退回默认值 —— 前台永远有一枚正常的药丸，
 * 后台会看到一条"先跑迁移"的提示。
 */

import { isConfigured, requireClient } from '../lib/supabase.js'
import { DEALS_TAB_DEFAULT_LABEL, normaliseDealsTabLabel } from './deal.js'
import { HOLIDAY_TAB_DEFAULT_LABEL, normaliseHolidayLabel } from './navViews.js'

/** 数据库里的 key。集中在这里，避免字符串散落各处。 */
export const SETTING_KEYS = {
  dealsTabLabel: 'deals_tab_label',
  holidayLabel: 'holiday_label',
  bestsellerLimit: 'bestseller_limit',
  navTags: 'nav_tags',
  hiddenCategories: 'hidden_categories',
  hiddenTags: 'hidden_tags',
  hiddenGroups: 'hidden_groups',
}

/** 一份完整的默认值。`cache` 始终是它的超集，组件可以直接读字段。 */
const DEFAULTS = {
  dealsTabLabel: DEALS_TAB_DEFAULT_LABEL,
  holidayLabel: HOLIDAY_TAB_DEFAULT_LABEL,
  /* BEST SELLER 视图最多展示多少件；后台可改，缺省 20。 */
  bestsellerLimit: 20,
  /* 自定义标签导航：JSON 数组 [{name, show}]，缺省空。 */
  navTags: [],
  /* 前台隐藏的分类名（后台可在设置里勾掉）。 */
  hiddenCategories: [],
  /* 前台隐藏的标签入口（NEW / BEST SELLER / AMAZON'S CHOICE / CHRISTMAS / 自定义）。 */
  hiddenTags: [],
  /* 前台隐藏的分组（TOPS / BOTTOMS / TRENDING / SETS & DRESSES …）。 */
  hiddenGroups: [],
}

let cache = { ...DEFAULTS }

/* 品牌级覆盖：settings 表按 key 前缀区分（brand:fs:deals_tab_label）。
 * 没有前缀的行是全局默认；某品牌没设置时自动回退到全局值。
 * 读一次全表即可，切品牌不重新请求。 */
let rowsByKey = new Map()
let settingsBrand = ''
let settingsBrands = []

function buildSettingsForBrands(rows, brandIds) {
  const next = { ...DEFAULTS }
  for (const [key, value] of rows) {
    if (!key.startsWith('brand:')) applyValue(next, key, value)
  }
  const keys = new Set()
  for (const [key] of rows) {
    for (const brandId of brandIds) {
      const prefix = `brand:${brandId}:`
      if (key.startsWith(prefix)) keys.add(key.slice(prefix.length))
    }
  }
  for (const key of keys) {
    const values = brandIds.map((brandId) => rows.get(`brand:${brandId}:${key}`) ?? rows.get(key))
    if (values.length && values.every((value) => value === values[0])) applyValue(next, key, values[0])
  }
  return next
}

function rebuildSettings() {
  cache =
    settingsBrands.length > 1
      ? buildSettingsForBrands(rowsByKey, settingsBrands)
      : buildSettings(rowsByKey, settingsBrand)
}

export function setSettingsBrand(brandId) {
  const list = (Array.isArray(brandId) ? brandId : [brandId])
    .map((value) => String(value || '').trim())
    .filter(Boolean)
  const next = [...new Set(list)]
  if (next.length === settingsBrands.length && next.every((value, index) => value === settingsBrands[index])) return
  settingsBrands = next
  settingsBrand = next.length === 1 ? next[0] : ''
  rebuildSettings()
  notify()
}

function scopedKey(key) {
  return settingsBrand ? `brand:${settingsBrand}:${key}` : key
}

/** settings 表的一行 → 对象字段（全局与品牌覆盖共用）。 */
function applyValue(next, key, value) {
  if (key === SETTING_KEYS.dealsTabLabel) next.dealsTabLabel = normaliseDealsTabLabel(value)
  if (key === SETTING_KEYS.holidayLabel) next.holidayLabel = normaliseHolidayLabel(value)
  if (key === SETTING_KEYS.bestsellerLimit) {
    const limit = Math.trunc(Number(value))
    next.bestsellerLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 200) : 20
  }
  if (key === SETTING_KEYS.hiddenCategories) {
    try {
      const parsed = JSON.parse(value || '[]')
      next.hiddenCategories = Array.isArray(parsed)
        ? parsed.map((name) => String(name ?? '').trim()).filter(Boolean)
        : []
    } catch {
      next.hiddenCategories = []
    }
  }
  if (key === SETTING_KEYS.hiddenTags) {
    try {
      const parsed = JSON.parse(value || '[]')
      next.hiddenTags = Array.isArray(parsed)
        ? parsed.map((name) => String(name ?? '').trim()).filter(Boolean)
        : []
    } catch {
      next.hiddenTags = []
    }
  }
  if (key === SETTING_KEYS.hiddenGroups) {
    try {
      const parsed = JSON.parse(value || '[]')
      next.hiddenGroups = Array.isArray(parsed)
        ? parsed.map((name) => String(name ?? '').trim()).filter(Boolean)
        : []
    } catch {
      next.hiddenGroups = []
    }
  }
  if (key === SETTING_KEYS.navTags) {
    try {
      const parsed = JSON.parse(value || '[]')
      next.navTags = Array.isArray(parsed)
        ? parsed
            .map((item) => ({ name: String(item?.name ?? '').trim(), show: item?.show !== false }))
            .filter((item) => item.name)
        : []
    } catch {
      next.navTags = []
    }
  }
}

/** 先套全局值，再用 brand:<id>: 前缀覆盖。 */
function buildSettings(rows, brandId) {
  const next = { ...DEFAULTS }
  const prefix = brandId ? `brand:${brandId}:` : ''

  for (const [key, value] of rows) {
    if (!key.startsWith('brand:')) applyValue(next, key, value)
  }
  if (prefix) {
    for (const [key, value] of rows) {
      if (key.startsWith(prefix)) applyValue(next, key.slice(prefix.length), value)
    }
  }
  return next
}
/* 'idle' → 还没请求；'loading'；'ready'（含"表不存在、用默认值"）；
 * 'missing' 单列出来，是因为后台要据此提示"先跑 12-settings.sql"。 */
let status = isConfigured ? 'idle' : 'ready'
let inflight = null

const listeners = new Set()

function notify() {
  listeners.forEach((fn) => fn())
}

/* ── reads ───────────────────────────────────────────────────────────────── */

/** 原始 key 的值（不受当前品牌影响）：用于比较多个品牌各自的命名。 */
export function getRawSettingValue(key) {
  return rowsByKey.get(String(key)) ?? ''
}

export function getSettings() {
  return cache
}

export function getSettingsStatus() {
  return status
}

export function subscribeSettings(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 迁移没跑时的报错长这样：`relation "public.settings" does not exist`。 */
function isMissingTable(error) {
  return /does not exist|42P01|not find the table/i.test(String(error?.message || ''))
}

/* ── loading ─────────────────────────────────────────────────────────────── */

export async function loadSettings({ silent = false } = {}) {
  if (!isConfigured) return cache
  if (inflight) return inflight

  if (!silent) {
    status = 'loading'
    notify()
  }

  inflight = (async () => {
    const { data, error } = await requireClient().from('settings').select('key, value')

    if (error) {
      /* 表不存在 → 用默认值继续，但把状态留住，后台据此提示。
       * 其它错误（离线、token 过期）不降级成 'missing'，否则会误导运营去跑
       * 一条已经跑过的 SQL。 */
      status = isMissingTable(error) ? 'missing' : status === 'idle' ? 'ready' : status
      notify()
      return cache
    }

    rowsByKey = new Map((data || []).map((row) => [String(row?.key ?? ''), row?.value ?? '']))
    rebuildSettings()
    status = 'ready'
    notify()
    return cache
  })()

  try {
    return await inflight
  } finally {
    inflight = null
  }
}

/* ── writes ──────────────────────────────────────────────────────────────── */

/**
 * 改秒杀专区的展示名。返回真正落库的那个字符串（已规整）。
 *
 * 用 upsert 而不是 update：第一次可能连默认行都还没有（迁移建表成功但
 * insert 被跳过、或者有人删了这行）。
 *
 * @param {unknown} value
 * @returns {Promise<string>}
 */
export async function setDealsTabLabel(value) {
  const label = normaliseDealsTabLabel(value)

  const { error } = await requireClient()
    .from('settings')
    .upsert(
      {
        key: scopedKey(SETTING_KEYS.dealsTabLabel),
        value: label,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' },
    )

  if (error) {
    if (isMissingTable(error)) {
      status = 'missing'
      notify()
      throw new Error('settings 表不存在。先在 Supabase 跑一次 supabase/12-settings.sql。')
    }
    throw new Error(error.message)
  }

  rowsByKey.set(scopedKey(SETTING_KEYS.dealsTabLabel), label)
  rebuildSettings()
  status = 'ready'
  notify()
  return label
}

/**
 * 改节日专区的展示名（`Holiday Picks` → `Christmas Shop`）。
 *
 * 和秒杀那个名字同一张表、同一套读写；节日是季节性的，运营每换一季改一次，
 * 不该为改个名字发一次版。
 *
 * @param {unknown} value
 * @returns {Promise<string>}
 */
export async function setHolidayLabel(value) {
  const label = normaliseHolidayLabel(value)

  const { error } = await requireClient()
    .from('settings')
    .upsert(
      {
        key: scopedKey(SETTING_KEYS.holidayLabel),
        value: label,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' },
    )

  if (error) {
    if (isMissingTable(error)) {
      status = 'missing'
      notify()
      throw new Error('settings 表不存在。先在 Supabase 跑一次 supabase/12-settings.sql。')
    }
    throw new Error(error.message)
  }

  rowsByKey.set(scopedKey(SETTING_KEYS.holidayLabel), label)
  rebuildSettings()
  status = 'ready'
  notify()
  return label
}

/** 恢复默认名。等价于用默认值调一次 `setDealsTabLabel`。 */
export async function resetDealsTabLabel() {
  return setDealsTabLabel(DEALS_TAB_DEFAULT_LABEL)
}

/** 恢复节日专区的默认名。 */
export async function resetHolidayLabel() {
  return setHolidayLabel(HOLIDAY_TAB_DEFAULT_LABEL)
}

/* 测试用：把缓存塞回默认值（不触网）。 */
export function __resetSettingsForTests() {
  rowsByKey = new Map()
  settingsBrand = ''
  cache = { ...DEFAULTS }
  status = 'ready'
  notify()
}

/**
 * BEST SELLER 视图的数量上限（1–200）。写进 settings 的 `bestseller_limit`。
 */
export async function setBestsellerLimit(value) {
  const limit = Math.min(200, Math.max(1, Math.trunc(Number(value)) || 20))
  const client = requireClient()
  const { error } = await client
    .from('settings')
    .upsert({ key: scopedKey(SETTING_KEYS.bestsellerLimit), value: String(limit) }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
  rowsByKey.set(scopedKey(SETTING_KEYS.bestsellerLimit), String(limit))
  rebuildSettings()
  notify()
  return limit
}

/**
 * 自定义标签导航。`names` 是标签名数组（顺序即导航顺序），全部标记为显示。
 * 存成 JSON 字符串：`[{"name":"Coquette","show":true}]`。
 */
export async function setNavTags(names) {
  const list = []
  const seen = new Set()
  for (const raw of Array.isArray(names) ? names : []) {
    const name = String(raw ?? '').trim()
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    list.push({ name, show: true })
  }

  const client = requireClient()
  const { error } = await client
    .from('settings')
    .upsert({ key: scopedKey(SETTING_KEYS.navTags), value: JSON.stringify(list) }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
  rowsByKey.set(scopedKey(SETTING_KEYS.navTags), JSON.stringify(list))
  rebuildSettings()
  notify()
  return list
}

/**
 * 前台隐藏的分类。传入的是"要隐藏"的分类名数组（大小写敏感，用后台原名）。
 */
export async function setHiddenCategories(names) {
  const list = [...new Set((Array.isArray(names) ? names : [])
    .map((name) => String(name ?? '').trim())
    .filter(Boolean))]

  const client = requireClient()
  const { error } = await client
    .from('settings')
    .upsert({ key: scopedKey(SETTING_KEYS.hiddenCategories), value: JSON.stringify(list) }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
  rowsByKey.set(scopedKey(SETTING_KEYS.hiddenCategories), JSON.stringify(list))
  rebuildSettings()
  notify()
  return list
}

/** 前台隐藏的标签入口（存标签显示名）。 */
export async function setHiddenTags(names) {
  const list = [...new Set((Array.isArray(names) ? names : [])
    .map((name) => String(name ?? '').trim())
    .filter(Boolean))]

  const client = requireClient()
  const { error } = await client
    .from('settings')
    .upsert({ key: scopedKey(SETTING_KEYS.hiddenTags), value: JSON.stringify(list) }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
  rowsByKey.set(scopedKey(SETTING_KEYS.hiddenTags), JSON.stringify(list))
  rebuildSettings()
  notify()
  return list
}

/** 前台隐藏的分组名（后台设置里勾掉）。 */
export async function setHiddenGroups(names) {
  const list = [...new Set((Array.isArray(names) ? names : [])
    .map((name) => String(name ?? '').trim())
    .filter(Boolean))]

  const client = requireClient()
  const { error } = await client
    .from('settings')
    .upsert({ key: scopedKey(SETTING_KEYS.hiddenGroups), value: JSON.stringify(list) }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
  rowsByKey.set(scopedKey(SETTING_KEYS.hiddenGroups), JSON.stringify(list))
  rebuildSettings()
  notify()
  return list
}
