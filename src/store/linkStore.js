/**
 * Amazon links
 * ════════════
 * The storefront needs two things it cannot get from the catalogue:
 *
 *   1. one ASIN per product, for the "View on Amazon" link
 *   2. which variant combinations actually have a listing, so a creator is told
 *      "this colour/size has no listing yet" instead of tapping a link that
 *      goes nowhere
 *
 * The `asins` table is allowlist-only — an anonymous visitor gets zero rows.
 * `supabase/04-product-links.sql` adds a deliberately narrow view that exposes
 * exactly those two facts and nothing else. Colour names and sizes are already
 * public in `products.specs`, so publishing which of them are linked reveals no
 * new information; the ASINs themselves do not travel.
 *
 *   {
 *     p003: { asin: 'B0H6XHHZ8N', linked: { 'Black|M': true, 'Black|L': true } },
 *   }
 *
 * Failure is quiet on purpose: if the view has not been created yet (someone
 * forgot to run 04) the fetch errors, the map stays empty and the UI simply
 * hides the links. A missing link must never break the storefront.
 */

import { supabase, isConfigured } from '../lib/supabase.js'
import { variantKey } from '../utils/asinStore.js'

const AMAZON_BASE = 'https://www.amazon.com/dp/'

/**
 * `select('*')` rather than an explicit column list, deliberately.
 *
 * The view gained `linked_variants` after its first version, so an explicit
 * list is a bet that the database has been migrated — and PostgREST answers a
 * missing column with 400 for the *whole* request, not a partial row. That bet
 * lost once: every link vanished on a database whose view was one column older,
 * even though the ASIN was sitting right there.
 *
 * `*` is version-agnostic: one request, no failed call in the network log, and
 * the shape of the answer tells us which version we are talking to.
 */
const SELECT_ALL = '*'

const CACHE_TTL = 15 * 60 * 1000
const cacheKey = (brand) => `mako:links:v2:${brand || 'all'}`

let cache = {}
let linkBrand = ''
let status = isConfigured ? 'idle' : 'ready'
let inflight = null

/**
 * Did the view tell us which variants are linked? False on an old view — the
 * link still works, only the "this combination has no listing yet" hint has to
 * stay quiet, because we cannot prove a combination is missing.
 */
let variantsKnown = false

const listeners = new Set()

function notify() {
  listeners.forEach((fn) => fn())
}

/* ── reads ───────────────────────────────────────────────────────────────── */

export function getLinks() {
  return cache
}

export function getLinksStatus() {
  return status
}

export function subscribeLinks(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function entryFor(productId) {
  return cache[String(productId)] || null
}

/** The ASIN behind one product, or '' */
export function getAsinForProduct(productId) {
  return entryFor(productId)?.asin || ''
}

/**
 * Amazon URL for one product, or '' when there is no ASIN.
 * Returning '' (rather than null or a placeholder URL) lets every caller use
 * the same truthiness test to decide whether to render the link at all.
 */
export function amazonUrlFor(productId) {
  const asin = getAsinForProduct(productId)
  return asin ? `${AMAZON_BASE}${asin}` : ''
}

/**
 * Does this exact colour/size combination have a listing?
 * Case-insensitive so a sheet key of "black|M" still matches "Black|M".
 *
 * When the view did not publish `linked_variants` we answer `true`: "I don't
 * know" must not be rendered as "there is no listing", because that tells a
 * creator her combination is unorderable when it may well be fine. The cost of
 * being wrong in that direction is a link that leads to a page where that size
 * is unavailable — the cost of the other direction is losing the sale.
 */
export function hasListingFor(productId, colour, size) {
  const entry = entryFor(productId)
  if (!entry) return false
  /* 轻量模式没有逐变体明细：有任意上架组合就先当作可买。 */
  if (!entry.linked) return Number(entry.linkedCount || 0) > 0
  if (!entry.variantsKnown) return true

  const key = variantKey(colour, size)
  if (entry.linked[key]) return true

  const lower = key.toLowerCase()
  return Object.keys(entry.linked).some((candidate) => candidate.toLowerCase() === lower)
}

/**
 * Storefront "has an ASIN" signal, safe to gate a purchase on.
 *
 * `hasListingFor` answers `false` for a product that is simply not in the map
 * yet — which is indistinguishable from "genuinely no listing". That is fine for
 * a hint, but wrong for greying a size out: while the links view is still
 * loading every combination would flash as sold out. So this returns `true`
 * ("assume it has a listing") until the view has actually been read (`status ===
 * 'ready'`), and only then falls back to `hasListingFor`. A transient fetch
 * failure therefore degrades to the old behaviour — sold-out marks only —
 * instead of blocking the whole storefront.
 */
export function listingKnownFor(productId, colour, size) {
  if (status !== 'ready') return true
  return hasListingFor(productId, colour, size)
}

/* ── loading ─────────────────────────────────────────────────────────────── */

export function setLinkBrand(brandId) {
  const next = String(brandId || '').trim()
  if (next === linkBrand) return
  linkBrand = next
  cache = {}
  status = 'idle'
  notify()
  if (isConfigured) loadLinks({ silent: true }).catch(() => {})
}

export async function loadLinks({ silent = false } = {}) {
  if (!isConfigured) return cache

  /* 同一浏览器会话内重复进入同一品牌：直接用缓存，第二次 0 流量。 */
  try {
    const raw = sessionStorage.getItem(cacheKey(linkBrand))
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.at && Date.now() - parsed.at < CACHE_TTL) {
        cache = parsed.rows || {}
        status = 'ready'
        notify()
        return cache
      }
    }
  } catch {
    /* ignore */
  }
  if (inflight) return inflight

  if (!silent) {
    status = 'loading'
    notify()
  }

  inflight = (async () => {
    try {
      /* 分页读：Supabase 单次 select 最多 1000 行。商品超过 1000 件后，
       * 排在后面的商品会拿不到 product_links 行，前台就把它们当成「没上架」。 */
      const PAGE = 1000

      const fetchAll = async (scoped, columns = SELECT_ALL) => {
        const rows = []
        for (let from = 0; ; from += PAGE) {
          let query = supabase
            .from('product_links')
            .select(columns)
            .range(from, from + PAGE - 1)
          if (scoped && linkBrand) query = query.eq('brand_id', linkBrand)
          const { data, error } = await query
          if (error) throw error
          rows.push(...(data || []))
          if (!data || data.length < PAGE) break
        }
        return rows
      }

      /* 先读轻量列（每商品只有计数）—— 20 万商品时全量变体 key 列表太重。
       * 37 迁移没跑时退回 '*'，功能不受影响。 */
      let light = true
      let rows
      const lightUnsupported = (() => {
        try {
          return sessionStorage.getItem('mako:links:light') === 'no'
        } catch {
          return false
        }
      })()

      if (!lightUnsupported) {
        try {
          rows = await fetchAll(
            Boolean(linkBrand),
            'product_id, asin, brand_id, linked_count',
          )
        } catch {
          light = false
        }
      } else {
        light = false
      }

      if (!light) {
        try {
          rows = await fetchAll(Boolean(linkBrand))
        } catch (error) {
          if (linkBrand && /brand_id/i.test(String(error?.message || ''))) {
            rows = await fetchAll(false)
          } else {
            throw error
          }
        }
        try {
          sessionStorage.setItem('mako:links:light', 'no')
        } catch {
          /* ignore */
        }
      }

      /* The shape of the rows tells us which version of the view this is: any
       * row carrying `linked_variants` means the newer definition. An empty
       * view cannot tell us anything, so treat it as "not known" — with no rows
       * there is nothing to hint about anyway. */
      const haveVariants = rows.some((row) => row && 'linked_variants' in row)
      if (!light && !haveVariants && rows.length > 0) {
        console.warn(
          '[mako] product_links has no `linked_variants` — links work, the ' +
            'per-variant hint is off. Re-run supabase/04-product-links.sql to restore it.',
        )
      }

      const next = {}
      for (const row of rows) {
        if (!row?.product_id) continue
        if (!('linked_variants' in row)) {
          next[String(row.product_id)] = {
            asin: row.asin ? String(row.asin) : '',
            linked: null,
            linkedCount: Number(row.linked_count) || 0,
            variantsKnown: false,
          }
          continue
        }
        const linked = {}
        const raw = row.linked_variants
        if (raw && typeof raw === 'object') {
          for (const key of Object.keys(raw)) linked[key] = true
        }
        next[String(row.product_id)] = {
          asin: row.asin ? String(row.asin) : '',
          linked,
          linkedCount: Object.keys(linked).length,
          variantsKnown: haveVariants,
        }
      }

      status = 'ready'
      variantsKnown = haveVariants
      cache = next
      try {
        sessionStorage.setItem(cacheKey(linkBrand), JSON.stringify({ at: Date.now(), rows: next }))
      } catch {
        /* 配额满了就算了 */
      }
      notify()
      return next
    } catch (err) {
      /* Most likely: 04-product-links.sql has not been run at all. Keep whatever
       * we already had so a transient failure does not blank the links. */
      status = 'error'
      if (!silent) console.warn('[mako] amazon links unavailable —', err?.message || err)
      notify()
      return cache
    } finally {
      inflight = null
    }
  })()

  return inflight
}

/** Test seam — lets the Node suites exercise the helpers without a network */
/** 打开详情时补这个商品的变体明细（轻量模式用）。 */
export async function ensureLinkVariants(productId) {
  const id = String(productId || '')
  if (!id || !isConfigured) return
  if (cache[id]?.linked) return

  const { data, error } = await supabase
    .from('product_links')
    .select('product_id, asin, linked_variants')
    .eq('product_id', id)
    .maybeSingle()
  if (error || !data) return

  const linked = {}
  if (data.linked_variants && typeof data.linked_variants === 'object') {
    for (const key of Object.keys(data.linked_variants)) linked[key] = true
  }
  cache = {
    ...cache,
    [id]: {
      asin: data.asin ? String(data.asin) : '',
      linked,
      linkedCount: Object.keys(linked).length,
      variantsKnown: true,
    },
  }
  notify()
}

/** 商品/ASIN 变化时调用：清掉会话缓存，下一次读取拿最新数据。 */
export function invalidateLinksCache() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('mako:links:v2:')) sessionStorage.removeItem(key)
    }
  } catch {
    /* ignore */
  }
}

export function __setLinksForTests(next) {
  cache = next && typeof next === 'object' ? next : {}
  status = 'ready'
  variantsKnown = true
  notify()
}
