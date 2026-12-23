/**
 * 网页端批量导入 — 规划与执行
 * ══════════════════════════════
 *
 * The browser twin of `npm run batch:upsert`. Same sheet, same four columns,
 * same guarantees — the point of the web version is that ops does not have to
 * open a terminal at 11pm, not that it gets its own rules.
 *
 * Everything here is pure except `executeImport`, which takes its writers as
 * arguments so `scripts/test-bulk-import.mjs` can drive the whole flow with
 * fakes and assert on the payloads. No Supabase import lives in this file.
 *
 * THE ONE DIFFERENCE FROM THE CLI
 * ───────────────────────────────
 * The CLI rejects a row with an empty ASIN. This module does not: 货号 + 颜色 +
 * 尺寸 is enough to build a variant, and an ASIN can be filled in later from
 * the editor's ASIN panel. Ops routinely gets sheets where the ASIN column is
 * still being copied in — dropping those rows would mean re-running the whole
 * import for a column that arrives tomorrow.
 *
 * WHAT IS NEVER TRUE OF AN EXISTING PRODUCT
 * ───────────────────────────────────────
 * name / image / category / badge / hidden / sort_order are not in the update
 * payload. The payload is literally `{ specs }`, passed to a writer that only
 * touches that one column, so "绝不覆盖" is a property of the shape and not a
 * promise in this comment.
 */

import {
  fold,
  readSheet,
  aggregate,
  dedupeExact,
  resolveConflicts,
  mergeVariants,
  planProducts,
  splitVariantKey,
  variantKey,
  HEADER_HINTS,
  alignValue,
  VALUE_ALIASES,
} from './asinsImportCore.js'
import { cleanProductName, DEFAULT_BRAND } from './importTitle.js'

/* 导入时只做**固定换算**（`2XL → XXL`），不做"像目录里哪个"的模糊匹配 ——
 * 浏览器这条路径拿不到一份可信的目录词表，而模糊匹配猜错会把两个尺码并成
 * 一个。空词表让 `alignValue` 只走别名表那一支。
 *
 * 这也是 CLI（`npm run batch:upsert`）一直在做的事：同一个别名表，两条导入
 * 路径就不会再各自孵出 `2XL` 和 `XXL` 两个尺码。 */
const EMPTY_VOCAB = { lower: new Map(), bySlug: new Map() }

/**
 * 表格里的尺码 → 目录里的拼写（目前只有 `2XL → XXL`）。
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function normaliseImportedSize(raw) {
  return alignValue(raw, EMPTY_VOCAB, VALUE_ALIASES).value
}

/** Same shape as `ASIN_PATTERN` in amazon.js, inlined so this module stays
 *  importable by Node with nothing but the pure core behind it. */
const ASIN_SHAPE = /^[A-Z0-9]{10}$/

/**
 * The header words that only survive the RIGHT decoding.
 *
 * 货号 / 颜色 / 尺寸 are two bytes in GBK and three in UTF-8, so a wrong
 * decoding turns them into replacement characters. `asin` / `sku` / `size` are
 * ASCII and survive every decoding there is — which is why the CSV probe must
 * not accept them: a GBK file decoded as UTF-8 still contains a perfectly
 * readable "ASIN", and that is exactly the file the probe has to catch.
 */
const DECODING_PROBES = ['货号', '款号', '颜色', '尺寸']

/* ── reading the sheet ─────────────────────────────────────────────────── */

/**
 * Grid → records. Like the core's `readTable`, except an empty ASIN is
 * information ("this combination has no listing yet") rather than a reason to
 * throw the row away.
 *
 * A row is only ever rejected for something that makes the VARIANT impossible:
 * no 货号, no 颜色 or no 尺寸. Those get a row number, because "第 47 行缺颜色"
 * is the difference between a ten-second fix and a re-export.
 *
 * An ASIN that is present but malformed (9 characters, a dash, a lowercase
 * with symbols) is also not fatal — the variant is built and the bad value is
 * skipped rather than stored. Writing it would poison `asins.variants`, and
 * `saveVariantAsins` only filters empties, not garbage.
 */
export function parseSheetGrid(rows) {
  /* 形态（4 列平铺 / 6 列平铺 / 6 列透视阶梯）由 core 的 readSheet 自动判别，
   * 这里只把结果原样返回 —— 老调用方拿到的字段一个不少，多出的 image/title
   * 供"上新"时写进商品。 */
  const parsed = readSheet(rows, { allowMissingAsin: true })
  /* 2XL / XXL 是同一个尺码：入口统一成目录里的 XXL，否则已有商品的
   * 2XL 规格会被当成一个新尺码，再追加一个 XXL，ASIN 就对不上了。 */
  const records = parsed.records.map((record) => ({
    ...record,
    size: normaliseImportedSize(record.size),
  }))
  return {
    records,
    rejected: parsed.rejected,
    blankRows: parsed.blankRows,
    headerLooksRight: parsed.headerLooksRight,
    header: parsed.header,
    layout: parsed.layout,
    headerRow: parsed.headerRow,
  }
}

/**
 * Rewrite each record's 货号 onto the spelling the database already uses.
 *
 * Matching is case/whitespace-insensitive because ops types 货号 by hand and
 * "g7f906" in a sheet means the product whose 货号 is "G7F906". Without this,
 * the merge would see a brand-new 货号 and create a second product for the
 * same item — the exact failure the whole feature exists to prevent.
 *
 * The core's `planProducts` matches on the exact string, so the rewrite has to
 * happen here, before anything is aggregated.
 */
export function alignSkus(records, dbProducts) {
  const byKey = new Map()
  for (const product of Array.isArray(dbProducts) ? dbProducts : []) {
    const key = fold(product?.sku).toLowerCase()
    if (key && !byKey.has(key)) byKey.set(key, String(product.sku).trim())
  }

  const fixes = []
  const out = (Array.isArray(records) ? records : []).map((record) => {
    const typed = fold(record.sku)
    const dbSku = byKey.get(typed.toLowerCase())
    if (!dbSku || dbSku === typed) return record
    fixes.push({ row: record.row, from: typed, to: dbSku })
    return { ...record, sku: dbSku }
  })

  return { records: out, fixes }
}

/**
 * Same 货号 + 颜色 + 尺寸 appearing twice, once with an ASIN and once without.
 *
 * The empty row is dropped before conflict resolution. Left in, it becomes a
 * conflict whose "first" row may be the empty one — which silently discards
 * the ASIN the sheet did provide. An empty cell carries no information, so
 * there is nothing to preserve by keeping it.
 */
export function preferFilledAsin(records) {
  const filled = new Set()
  for (const record of Array.isArray(records) ? records : []) {
    if (record.asin) filled.add(`${record.sku}||${variantKey(record)}`)
  }

  const kept = []
  let dropped = 0
  for (const record of Array.isArray(records) ? records : []) {
    if (!record.asin && filled.has(`${record.sku}||${variantKey(record)}`)) {
      dropped++
      continue
    }
    kept.push(record)
  }
  return { records: kept, dropped }
}

/* ── CSV encoding ──────────────────────────────────────────────────────── */

/**
 * Does this text's first line contain one of the decoding-sensitive header
 * words? Deliberately narrower than the core's `headerLooksRight`: this one is
 * answering "is this the right character set", not "is this our table", and
 * only a CJK word can tell the two apart.
 */
function decodingProbeHits(text) {
  const firstLine = String(text ?? '').split(/\r?\n/)[0] || ''
  const cells = firstLine
    .split(',')
    .map((cell) => fold(cell.replace(/^"+|"+$/g, '')))
  return cells.some((cell) => DECODING_PROBES.includes(cell))
}

/**
 * Pick the decoding of a CSV that actually contains the header.
 *
 * Excel on a Chinese Windows exports 货号 as GBK, not UTF-8. Decoding those
 * bytes as UTF-8 yields replacement characters where 货号 was, and the import
 * then reports "第一行不像表头" on a perfectly good file. So: try UTF-8, and if
 * the first line does not carry a decoding-sensitive header word, try GBK and
 * take whichever does.
 *
 * A sheet whose header is English-only is pure ASCII, decodes the same either
 * way, and lands on UTF-8 — which is what it is. `decodable` is a parameter so
 * the test can run the decision without a real TextDecoder, and so a browser
 * without GBK support (all of them have it, but a future one might not) degrades
 * to UTF-8 instead of throwing.
 */
export function pickCsvText(bytes, decodable = ['utf-8', 'gbk']) {
  const buffer = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  let first = null

  for (const encoding of decodable) {
    let text
    try {
      text = new TextDecoder(encoding).decode(buffer)
    } catch {
      continue
    }
    if (first === null) first = text
    if (decodingProbeHits(text)) return { text, encoding }
  }

  return { text: first ?? '', encoding: decodable[0] || 'utf-8' }
}

/* ── the plan ──────────────────────────────────────────────────────────── */

/**
 * Everything the preview modal needs to show and `executeImport` needs to do.
 *
 * `create` / `update` come straight from the core's `planProducts`, so the
 * "new rows only" semantics of `hideNew` are the ones the CLI is tested on.
 * `asinWrites` are pre-merged with what the database already holds, which is
 * what makes the merge additive: `saveVariantAsins` replaces a row's map, so
 * it is handed the union and never the sheet's slice of it.
 */
export function planImport({
  grid,
  dbProducts = [],
  existingAsins = {},
  hideNew = true,
  conflictPolicy = 'first',
  brand = DEFAULT_BRAND,
  /* 新商品的品牌：表格第 7 列优先，其次弹窗里选的。已有商品不改品牌。 */
  brandId = '',
  brandLocked = false,
  titleOptions = {},
  placeAtTop = false,
  appendNewSpecs = false,
  knownBrands,
} = {}) {
  const parsed = parseSheetGrid(grid)
  const aligned = alignSkus(parsed.records, dbProducts)
  const { records: deduped, dropped: droppedDuplicates } = dedupeExact(aligned.records)
  const preferred = preferFilledAsin(deduped)
  const { records: resolved, conflicts } = resolveConflicts(preferred.records, conflictPolicy)
  const bySku = aggregate(resolved)

  /* ── 每个货号的元信息：颜色顺序、尺码、颜色图、标题 ──
   * 颜色顺序取表格出现顺序（新商品的 specs 就按这个排）；颜色图取该颜色第一条
   * 非空链接；同一颜色出现第二张不同图时记下来，预览里要提示。 */
  const meta = {}
  for (const record of resolved) {
    const entry =
      meta[record.sku] ||
      (meta[record.sku] = {
        colours: [],
        sizes: [],
        images: {},
        title: '',
        multiImage: [],
        brand: '',
      })
    if (!entry.colours.includes(record.colour)) entry.colours.push(record.colour)
    if (!entry.sizes.includes(record.size)) entry.sizes.push(record.size)
    if (record.image) {
      if (!entry.images[record.colour]) entry.images[record.colour] = record.image
      else if (entry.images[record.colour] !== record.image && !entry.multiImage.includes(record.colour)) {
        entry.multiImage.push(record.colour)
      }
    }
    if (!entry.title && record.title) entry.title = record.title
    if (!entry.brand && record.brand) entry.brand = record.brand
  }

  /* 新商品：名字从标题清洗（去品牌/人群词、去末尾颜色与尺码），图片取第一张。 */
  for (const [sku, entry] of Object.entries(meta)) {
    const cleaned = cleanProductName(entry.title, {
      colours: entry.colours,
      sizes: entry.sizes,
      brand,
      ...titleOptions,
    })
    entry.name = cleaned.name
    entry.stripped = cleaned.stripped
    entry.image = Object.values(entry.images)[0] || ''
  }

  /* 品牌解析：表格写了就用表格的（缩写，大小写不敏感），否则用弹窗里选的；
   * 传了 knownBrands 时校验，未知的记进 unknownBrands 供预览提示。 */
  const allowBrands = Array.isArray(knownBrands) && knownBrands.length ? knownBrands : null
  const unknownBrands = []
  /* 锁定时：表格里写了别的品牌 → 整批拒绝（不是悄悄改成当前品牌）。 */
  const brandConflicts = []
  for (const [sku, entry] of Object.entries(meta)) {
    const fromSheet = String(entry.brand || '').trim().toLowerCase()
    const locked = String(brandId || '').trim().toLowerCase()
    if (brandLocked && fromSheet && locked && fromSheet !== locked) {
      brandConflicts.push({ sku, brand: fromSheet, expected: locked })
    }
    const resolved = brandLocked ? locked : fromSheet || locked
    if (resolved && allowBrands && !allowBrands.includes(resolved)) {
      if (!unknownBrands.includes(resolved)) unknownBrands.push(resolved)
    }
    entry.brandId = resolved
  }

  /* 已有商品：只补全缺失的标题/主图，不覆盖已经填好的内容。 */
  const backfill = []
  const backfillIndex = new Map(dbProducts.filter((product) => product.sku).map((product) => [product.sku, product]))
  for (const [sku, entry] of Object.entries(meta)) {
    const existing = backfillIndex.get(sku)
    if (!existing) continue
    const patch = {}
    const currentName = String(existing.name || '').trim()
    if ((!currentName || currentName === sku) && String(entry.name || '').trim()) {
      patch.name = entry.name
    }
    if (
      (!existing.image || /placeholder/i.test(String(existing.image))) &&
      String(entry.image || '').trim()
    ) {
      patch.image = entry.image
    }
    if (Object.keys(patch).length) backfill.push({ product: existing, patch })
  }

  const bySkuNew = {}
  const bySkuExisting = {}
  const dbBySku = new Map(dbProducts.filter((product) => product.sku).map((product) => [product.sku, product]))

  /* ASIN 优先：同一货号里，如果新行的 ASIN 已经在库中另一个颜色下，
   * 说明只是颜色写法不同 —— 归一到那个已有颜色，绝不追加一个重复颜色。 */
  for (const [sku, variants] of Object.entries(bySku)) {
    const existing = dbBySku.get(sku)
    if (!existing) continue
    const currentAsins = existingAsins?.[sku] || {}
    const asinColour = new Map()
    for (const [key, asin] of Object.entries(currentAsins)) {
      const value = String(asin || "").trim().toUpperCase()
      if (!value) continue
      asinColour.set(value, splitVariantKey(key).colour)
    }
    const existingSpecs = existing.specs || {}
    const colourAxis = existingSpecs.Colour || existingSpecs.Color || []
    const sameColour = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
    const remaps = new Map()
    for (const [key, asin] of Object.entries(variants)) {
      const value = String(asin || "").trim().toUpperCase()
      if (!value) continue
      const target = asinColour.get(value)
      if (!target) continue
      const { colour } = splitVariantKey(key)
      if (sameColour(colour, target)) continue
      if (colourAxis.some((name) => sameColour(name, target))) remaps.set(colour, target)
    }
    if (!remaps.size) continue
    const canonical = {}
    for (const [key, asin] of Object.entries(variants)) {
      const { colour, size } = splitVariantKey(key)
      canonical[variantKey({ colour: remaps.get(colour) || colour, size })] = asin
    }
    bySku[sku] = canonical
  }
  for (const [sku, variants] of Object.entries(bySku)) {
    if (dbBySku.has(sku)) bySkuExisting[sku] = variants
    else bySkuNew[sku] = variants
  }

  /* appendNewSpecs：表格里出现的新颜色/尺码追加到已有商品的规格里
   * （默认关闭，保持"已有商品不被改写"的旧行为；后台导入时打开）。 */
  const mergeExisting = appendNewSpecs === true
  const { create, update } = planProducts(
    dbProducts,
    mergeExisting ? { ...bySkuNew, ...bySkuExisting } : bySkuNew,
    { hideNew, meta, placeAtTop },
  )

  /* 只保留真的新增了颜色/尺码的更新，避免把几千个商品全部重写一遍。 */
  const specsAfter = new Map()
  const updates = []
  for (const entry of update) {
    /* 货号撞到别的品牌：不碰它的规格，也不写它的 ASIN。 */
    const owner = String(entry.product.brand_id || '').trim()
    if (brandId && owner && owner !== brandId) continue
    specsAfter.set(entry.product.sku, entry.specs)
    if (mergeExisting && entry.added && Object.keys(entry.added).length) updates.push(entry)
  }

  const asinWrites = []
  const unmatched = []
  let unchangedAsins = 0

  for (const [sku, variants] of Object.entries(bySku)) {
    const current = (existingAsins && existingAsins[sku]) || {}
    const existingProduct = dbBySku.get(sku)

    /* 已有商品：严格匹配。颜色/尺码不在该商品的规格里 → 跳过并报出来，
     * 绝不新增颜色 —— 那会让前台多出一个几乎一样的颜色胶囊。 */
    if (existingProduct) {
      const owner = String(existingProduct.brand_id || '').trim()
      if (brandId && owner && owner !== brandId) continue
      const specs = specsAfter.get(sku) || existingProduct.specs || {}
      const colourAxis = specs.Colour || specs.Color || specs.colour || []
      const sizeAxis = specs.Size || specs.size || []
      for (const key of Object.keys(variants)) {
        const { colour, size } = splitVariantKey(key)
        if (!colourAxis.includes(colour)) {
          unmatched.push({ sku, variant: key, reason: `颜色「${colour}」不在该商品的规格里` })
        } else if (!sizeAxis.includes(size)) {
          unmatched.push({ sku, variant: key, reason: `尺码「${size}」不在该商品的规格里` })
        }
      }
    }

    const incoming = {}
    for (const [key, asin] of Object.entries(variants)) {
      if (!asin) continue
      const listed = existingProduct
        ? !unmatched.some((entry) => entry.sku === sku && entry.variant === key)
        : true
      if (listed) incoming[key] = asin
    }
    if (!Object.keys(incoming).length) continue

    const merged = mergeVariants(current, incoming)
    /* 「除非 ASIN 有更新」：一条没变的 ASIN 不写库，统计里单独算作 unchanged。 */
    if (!merged.added && !merged.updated) {
      unchangedAsins += Object.keys(incoming).length
      continue
    }

    asinWrites.push({ sku, variants: merged.merged, ...merged })
  }

  /* 同一货号里一个 ASIN 只能对应一个"颜色|尺码"；共用一定来自漏填/解析错位。 */
  const duplicateAsins = []
  for (const write of asinWrites) {
    const byAsin = new Map()
    for (const [key, asin] of Object.entries(write.variants || {})) {
      const value = String(asin || '').trim()
      if (!value) continue
      if (!byAsin.has(value)) byAsin.set(value, [])
      byAsin.get(value).push(key)
    }
    for (const [asin, keys] of byAsin) {
      if (keys.length > 1) duplicateAsins.push({ sku: write.sku, asin, keys })
    }
  }

  const createdSkus = new Set(create.map((row) => row.sku))
  const details = Object.entries(bySku).map(([sku, variants]) => {
    const keys = Object.keys(variants)
    const pairs = keys.map(splitVariantKey)
    const entry = meta[sku] || {}
    return {
      sku,
      kind: createdSkus.has(sku) ? 'new' : 'merge',
      variants: keys.length,
      colours: [...new Set(pairs.map((pair) => pair.colour).filter(Boolean))],
      sizes: [...new Set(pairs.map((pair) => pair.size).filter(Boolean))],
      asins: keys.filter((key) => variants[key]).length,
      images: Object.keys(entry.images || {}).length,
      name: entry.name || '',
      title: entry.title || '',
      stripped: entry.stripped || [],
      multiImage: entry.multiImage || [],
    }
  })

  const missingAsinRows = resolved.filter((record) => !record.asin).length
  const invalidAsinRows = resolved.filter((record) => !record.asinValid).length
  const variantsWithoutAsin = Object.values(bySku).reduce(
    (sum, variants) => sum + Object.values(variants).filter((asin) => !asin).length,
    0,
  )

  return {
    parse: parsed,
    layout: parsed.layout,
    spellingFixes: aligned.fixes,
    droppedDuplicates: droppedDuplicates + preferred.dropped,
    conflicts,
    unmatched,
    unknownBrands,
    brandConflicts,
    meta,
    create,
    update: updates,
    asinWrites,
    duplicateAsins,
    bySku,
    details,
    variantsWithoutAsin,
    summary: {
      totalRows: parsed.records.length + parsed.rejected.length,
      newSkus: create.length,
      mergedSkus: Object.keys(bySkuExisting).length,
      errorRows: parsed.rejected.length,
      missingAsinRows,
      invalidAsinRows,
      newVariants: create.reduce((sum, row) => sum + row.variantCount, 0),
      asinsToWrite: asinWrites.reduce((sum, write) => sum + write.added + write.updated, 0),
      asinsUnchanged: unchangedAsins,
      images: details.reduce((sum, detail) => sum + detail.images, 0),
      unmatched: unmatched.length,
    },
  }
}

/** True when there is nothing to write — an empty sheet, or one where every
 *  row was rejected. The modal uses it to disable "确认导入" instead of
 *  letting the operator find out from a toast. */
export function planIsEmpty(plan) {
  if (!plan) return true
  return !plan.create.length && !plan.update.length && !plan.asinWrites.length && !(plan.backfill || []).length
}

/* ── execution ─────────────────────────────────────────────────────────── */

/**
 * Write the plan. Every writer is injected:
 *
 *   createProduct(row)          → the store's creator; the database assigns the id
 *   updateProductSpecs(id, spec)→ writes the `specs` column and nothing else
 *   saveVariantAsins(sku, map)  → upserts one asins row (map is already merged)
 *
 * Order is deliberate. Products first, because an ASIN row for a 货号 that
 * failed to insert is an orphan nothing can see. ASINs last, because a product
 * that exists with a colour but no ASIN is recoverable from the editor, while
 * the reverse is not recoverable at all.
 *
 * A failure never aborts the run: one bad 货号 (a duplicate id race, a dropped
 * connection) must not cost the other 40 rows. It lands in `skipped` and the
 * result modal says so by name.
 */
export async function executeImport(plan, deps = {}) {
  const {
    isAdmin = true,
    createProduct,
    updateProductSpecs,
    saveVariantAsins,
    saveVariantAsinsBulk,
    updateProduct,
    onProgress,
  } = deps

  if (!isAdmin) {
    throw new Error('Not signed in as an administrator — nothing was written.')
  }
  for (const [name, fn] of [
    ['createProduct', createProduct],
    ['updateProductSpecs', updateProductSpecs],
    ['saveVariantAsins', saveVariantAsins],
  ]) {
    if (typeof fn !== 'function') throw new Error(`Import needs a ${name} writer`)
  }

  const stats = {
    created: 0,
    merged: 0,
    asinsAdded: 0,
    asinsUpdated: 0,
    skipped: [],
  }
  const written = new Set()

  const total = plan.create.length + plan.update.length + plan.asinWrites.length
  let done = 0
  const step = (phase) => {
    done++
    onProgress?.({ phase, done, total })
  }

  for (const row of plan.create) {
    try {
      await createProduct(row)
      stats.created++
      written.add(row.sku)
    } catch (error) {
      const message = String(error?.message || error)
      stats.skipped.push({
        sku: row.sku,
        error: /duplicate key|products_sku_unique|23505/i.test(message)
          ? '这个货号在商品库里已经存在（可能属于其他品牌），已跳过；刷新后再导入会按已有货号合并'
          : message,
      })
    }
    step('create')
  }

  for (const entry of plan.backfill || []) {
    try {
      if (typeof updateProduct !== 'function') continue
      await updateProduct(entry.product.id, entry.patch)
      stats.backfilled++
    } catch (error) {
      stats.skipped.push({ sku: entry.product.sku, error: error?.message || String(error) })
    }
  }

  for (const entry of plan.update) {
    try {
      await updateProductSpecs(entry.product.id, entry.specs)
      stats.merged++
      written.add(entry.product.sku)
    } catch (error) {
      stats.skipped.push({ sku: entry.product.sku, error: error?.message || String(error) })
    }
    step('update')
  }

  /* 有批量写入器就一次写完；失败再退回逐条，保证不会整批丢掉。 */
  const pending = plan.asinWrites.filter((write) => written.has(write.sku))
  let bulkDone = false
  if (typeof saveVariantAsinsBulk === 'function' && pending.length > 1) {
    try {
      await saveVariantAsinsBulk(
        pending.map((write) => ({ sku: write.sku, variants: write.variants })),
      )
      for (const write of pending) {
        stats.asinsAdded += write.added
        stats.asinsUpdated += write.updated
      }
      bulkDone = true
    } catch {
      bulkDone = false
    }
  }

  for (const write of bulkDone ? [] : pending) {
    try {
      await saveVariantAsins(write.sku, write.variants)
      stats.asinsAdded += write.added
      stats.asinsUpdated += write.updated
    } catch (error) {
      stats.skipped.push({ sku: write.sku, error: error?.message || String(error) })
    }
  }
  for (const write of pending) step('asins')

  stats.variantsWithoutAsin = plan.variantsWithoutAsin
  return stats
}
