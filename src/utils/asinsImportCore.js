/**
 * Incremental ASIN import — pure helpers
 * ═════════════════════════════════════════
 *
 * No I/O, no Supabase, no XLSX. Everything here takes plain values and returns
 * plain values, so `scripts/test-asins-import.mjs` can prove the behaviour
 * without a network or a spreadsheet. The CLI wrapper is
 * `scripts/import-asins.mjs`.
 *
 * LIVES IN src/ ON PURPOSE
 * ───────────────────────
 * The browser import ("Import (CSV/XLSX)" in /#/admin/products) needs exactly
 * these rules — append-only specs, key-by-key variant merge, `--hide-new`
 * asymmetry — and a second copy in `src/utils/bulkImport.js` would be a second
 * place for them to drift. So the module lives here, and
 * `scripts/asins-import-core.mjs` is a one-line re-export shim so the CLI and
 * its tests keep importing the same path they always did.
 *
 * WHY THIS IS SEPARATE FROM push-supabase.mjs
 * ───────────────────────────────────────────
 * `push-supabase.mjs` is a full mirror: it upserts whole product rows taken from
 * `src/data/products.js`, so re-running it overwrites name / category / image
 * with whatever the shipped file says. That is right for a first import and
 * wrong for "add ASINs to a live catalogue": ops has spent weeks filling in
 * names and photos through /#/admin, and none of that lives in the file.
 *
 * So this importer is additive by construction, not by convention:
 *   · asins.variants  → merged key by key; a key the sheet does not mention is
 *                       never touched, and nothing is ever deleted
 *   · products        → existing rows get `specs` updated and NOTHING else;
 *                       new rows are inserted with placeholder name/category
 *                       and, when asked, `hidden: true` so a half-finished
 *                       seasonal drop is invisible on the storefront
 *
 * WHY SPECS MAY ONLY EVER BE APPENDED
 * ───────────────────────────────────
 * A v4 selection code stores option *indexes* into `product.specs[type]`, and a
 * legacy code stores the product's position in the catalogue. Reordering or
 * removing an option silently re-points every code already in a creator's
 * inbox at a different colour. Appending is the only safe mutation, which is
 * why `mergeSpecs` never sorts, never dedupes by rewriting, and never drops.
 */

/** A 2XL is an XXL. The catalogue has always spelled it XXL (and 3XL/4XL/5XL
 *  with the digit first), so the sheet's `2XL` would otherwise create a second
 *  size that looks identical to a creator.
 *
 *  Same table handles colour drift — add a line here when the sheet and the
 *  catalogue disagree on something the importer cannot infer, e.g.
 *      'black and white': 'Black&white',
 *  Left empty by default on purpose: a wrong colour merge attaches the wrong
 *  ASIN to a colour, which is worse than an extra chip a human can fix. */
export const VALUE_ALIASES = {
  // US size notation → the spelling the catalogue already uses.
  '2xl': 'XXL',
  // Some sheets spell it in lower case; force both spellings to the catalogue's XXL.
  xxl: 'XXL',
  // IB-SKU sheets say `Navy`, the catalogue has said `Navy Blue` for 18
  // products since the first import. Same colour; without this the storefront
  // would show two chips that mean one thing.
  navy: 'Navy Blue',
}

/** @deprecated kept so older call sites keep working */
export const SIZE_ALIASES = VALUE_ALIASES

export const DEFAULT_SPEC_ORDER = ['Colour', 'Size']

/* ── text normalisation ─────────────────────────────────────────────────── */

/** Trim the edges and collapse runs of whitespace — including the ones that
 *  copy/paste out of Excel likes to smuggle in (nbsp, tabs, full-width space),
 *  plus the byte-order mark Excel puts in front of a CSV's first header cell. */
export function fold(value) {
  return String(value ?? '')
    .replace(/[\ufeff\u00a0\u3000\u200b\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Letters and digits only, lowercased. `Blue&green`, `Blue Green` and
 *  `blue-green` all collapse to `bluegreen` — that is the point: it lets the
 *  importer recognise a spelling drift without pretending to understand
 *  colour names. */
export function slug(value) {
  return fold(value).toLowerCase().replace(/[^a-z0-9]/g, '')
}

/* ── reading the sheet ──────────────────────────────────────────────────── */

/** Exported so the browser-side CSV reader can recognise a header without
 *  parsing the whole sheet first (see `pickCsvText` in bulkImport.js). */
export const HEADER_HINTS = [
  '货号',
  'asin',
  '颜色',
  '尺寸',
  '图片',
  '标题',
  'sku',
  'colour',
  'color',
  'size',
  'image',
  'title',
]

/**
 * Turn the raw 2-D grid from the spreadsheet into records.
 *
 * Two things are deliberately lossy-but-reported:
 *   · fully blank rows are dropped and counted. Excel keeps the used-range
 *     dimensions long after the data ends, so a 3 295-row export routinely
 *     reports a `!ref` of 3 773 rows; importing those 477 blanks would create
 *     477 empty variants.
 *   · rows missing any of the four fields are rejected with a reason rather
 *     than guessed at.
 *
 * `allowMissingAsin` (default false) changes the ASIN column from "required"
 * to "optional": a row with a 货号 + colour + size but no ASIN is kept with
 * `asin: ''` instead of rejected. This is how the batch importer records a
 * variant that exists but has no listing yet — on the storefront such a
 * combination is treated as Sold Out. The ASIN-only importers keep the default,
 * because a row with no ASIN has nothing to import there.
 */
/** ASIN 的形状：10 位大写字母/数字。写错的值只是不写，不否决整条变体。 */
const ASIN_SHAPE = /^[A-Z0-9]{10}$/

/** 去空格/连字符后再校验：从 Excel 复制的 ASIN 常带 `B0C-1JS8-VJ4` 这种分隔符。 */
function normaliseAsinCell(value) {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

export function readTable(rows, { allowMissingAsin = false } = {}) {
  const grid = Array.isArray(rows) ? rows : []
  const header = (grid[0] || []).map((cell) => fold(cell).toLowerCase())
  const headerLooksRight = header.some((cell) => HEADER_HINTS.includes(cell))

  const records = []
  const rejected = []
  let blankRows = 0
  /* 合并单元格：货号只写在第一行，下面为空 —— 向下继承。 */
  let lastSku = ''

  for (let i = 1; i < grid.length; i++) {
    const row = grid[i] || []
    const cells = [row[0], row[1], row[2], row[3]].map(fold)
    const rowNumber = i + 1

    if (cells.every((cell) => cell === '')) {
      blankRows++
      continue
    }

    const col = {
      sku: columnIndex(header, 'sku', 0),
      asin: columnIndex(header, 'asin', 1),
      colour: columnIndex(header, 'colour', 2),
      size: columnIndex(header, 'size', 3),
    }
    const [rawSku, rawAsin, colour, size] = [col.sku, col.asin, col.colour, col.size].map(
      (index) => fold(index < 0 ? '' : row[index] ?? ''),
    )
    /* 合并单元格：当前行没写货号时沿用上一行的（仅当本行确实有变体数据）。 */
    const sku = rawSku || ((rawAsin || colour || size) ? lastSku : '')
    if (sku) lastSku = sku
    else lastSku = ''
    const missing = []
    if (!sku) missing.push('货号')
    if (!allowMissingAsin && !rawAsin) missing.push('ASIN')
    if (!colour) missing.push('颜色')
    if (!size) missing.push('尺寸')

    if (missing.length) {
      rejected.push({ row: rowNumber, reason: `空字段：${missing.join('、')}`, cells })
      continue
    }

    /* No ASIN → keep the row, but with an empty ASIN. It still contributes its
     * colour+size to the product's specs, just not to the ASIN map. */
    if (!rawAsin) {
      records.push({ row: rowNumber, sku, asin: '', colour, size, asinCased: false })
      continue
    }

    const asin = normaliseAsinCell(rawAsin)
    if (!ASIN_SHAPE.test(asin)) {
      rejected.push({ row: rowNumber, reason: `ASIN 格式不对（${asin.length} 位）`, cells })
      continue
    }

    records.push({ row: rowNumber, sku, asin, colour, size, asinCased: asin !== rawAsin })
  }

  return { records, rejected, blankRows, headerLooksRight, header }
}

/* ── deduplication ──────────────────────────────────────────────────────── */

export const rowKey = (r) => `${r.sku}|${r.colour}|${r.size}|${r.asin}`
export const variantKey = (r) => `${r.colour}|${r.size}`

/** Rows identical in all four columns. Keep the first, count the rest. */
export function dedupeExact(records) {
  const seen = new Set()
  const kept = []
  let dropped = 0
  for (const record of records) {
    const key = rowKey(record)
    if (seen.has(key)) {
      dropped++
      continue
    }
    seen.add(key)
    kept.push(record)
  }
  return { records: kept, dropped }
}

/* ── vocabulary alignment ───────────────────────────────────────────────── */

/**
 * Build a lookup from the values the catalogue already uses.
 *
 * `list` keeps the original spellings in first-seen order (used for reporting
 * and for near-miss suggestions). `lower` and `bySlug` are the two matching
 * strategies, tried in that order — exact spelling beats punctuation-blind
 * matching, so a real `Black&white` is never rewritten into `Black and White`.
 */
export function buildVocabulary(values) {
  const list = []
  const lower = new Map()
  const bySlug = new Map()

  for (const raw of Array.isArray(values) ? values : []) {
    const value = fold(raw)
    if (!value) continue
    if (!lower.has(value.toLowerCase())) {
      lower.set(value.toLowerCase(), value)
      list.push(value)
    }
    const key = slug(value)
    if (key && !bySlug.has(key)) bySlug.set(key, value)
  }

  return { list, lower, bySlug }
}

/**
 * Map one spreadsheet value onto the catalogue's own spelling.
 *
 * Returns `how` so the CLI can tell the operator *why* a value changed:
 *   exact       already spelled that way
 *   case        differed only in case
 *   punctuation differed only in spaces / `&` / `-`
 *   alias       hit the size alias table (2XL → XXL)
 *   new         no match — kept verbatim, needs a human decision
 */
export function alignValue(raw, vocabulary, aliases = VALUE_ALIASES) {
  const value = fold(raw)
  if (!value) return { value: '', how: 'empty' }

  const direct = vocabulary.lower.get(value.toLowerCase())
  if (direct !== undefined) {
    return { value: direct, how: direct === value ? 'exact' : 'case' }
  }

  const bySlug = vocabulary.bySlug.get(slug(value))
  if (bySlug !== undefined) return { value: bySlug, how: 'punctuation' }

  const alias = aliases[value.toLowerCase()]
  if (alias) {
    const resolved = vocabulary.lower.get(alias.toLowerCase())
    return { value: resolved ?? alias, how: 'alias' }
  }

  return { value, how: 'new' }
}

/** Rewrite every record's colour and size onto catalogue spellings. */
export function alignRecords(records, { colours, sizes }, aliases = VALUE_ALIASES) {
  const changes = []
  const out = records.map((record) => {
    const colour = alignValue(record.colour, colours, aliases)
    const size = alignValue(record.size, sizes, aliases)
    if (colour.how !== 'exact') {
      changes.push({ field: '颜色', from: record.colour, to: colour.value, how: colour.how })
    }
    if (size.how !== 'exact') {
      changes.push({ field: '尺寸', from: record.size, to: size.value, how: size.how })
    }
    return { ...record, colour: colour.value, size: size.value }
  })

  // Collapse the report: one line per distinct (field, from, to), with a count
  const seen = new Map()
  for (const change of changes) {
    const key = `${change.field}|${change.from}|${change.to}|${change.how}`
    const hit = seen.get(key)
    if (hit) hit.count++
    else seen.set(key, { ...change, count: 1 })
  }

  return { records: out, changes: [...seen.values()] }
}

/* ── near-miss suggestions ──────────────────────────────────────────────── */

/** Plain Levenshtein, capped — only used to suggest, never to decide. */
export function editDistance(a, b, cap = 3) {
  const s = String(a)
  const t = String(b)
  if (Math.abs(s.length - t.length) > cap) return cap + 1
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i)
  for (let i = 1; i <= s.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1
      const value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      row.push(value)
      if (value < best) best = value
    }
    if (best > cap) return cap + 1
    prev = row
  }
  return prev[t.length]
}

/**
 * Values that matched nothing but are one character away from something the
 * catalogue already has.
 *
 * Reported, never applied. `Dust Pink` is almost certainly a typo for
 * `Dusty Pink`, but "almost certainly" is not a basis for rewriting a variant
 * key — a wrong merge silently attaches the wrong ASIN to a colour.
 *
 * Deliberately narrow: one edit, and only for words long enough that the
 * difference is meaningful. Loosening this to two edits turns the report into
 * noise — `Light Green ≈ Light Grey`, `Mint ≈ Pink`, `8 ≈ S` — and a warning
 * nobody reads is worse than no warning.
 */
export function nearMisses(values, vocabulary, { maxDistance = 1, minLength = 5 } = {}) {
  const out = []
  for (const value of values) {
    const key = slug(value)
    if (key.length < minLength) continue
    let best = null
    for (const candidate of vocabulary.list) {
      const other = slug(candidate)
      if (other.length < minLength) continue
      const distance = editDistance(key, other, maxDistance)
      if (distance <= maxDistance && distance > 0 && (!best || distance < best.distance)) {
        best = { candidate, distance }
      }
    }
    if (best) out.push({ value, candidate: best.candidate, distance: best.distance })
  }
  return out
}

/* ── conflict detection ─────────────────────────────────────────────────── */

/**
 * Same 货号 + 颜色 + 尺寸, two different ASINs.
 *
 * There is no correct answer here — one of the two listings is the one ops
 * actually wants, and only a human knows which. So the default policy is
 * `first` (deterministic, and in practice the new batch sits at the top of the
 * export) but every conflict is printed with both values so it can be
 * overruled before a single row is written.
 *
 *   first  keep the first row seen
 *   last   keep the last row seen
 *   skip   write neither — leaves the key exactly as the database has it
 */
export function resolveConflicts(records, policy = 'first') {
  const groups = new Map()
  for (const record of records) {
    const key = `${record.sku}||${variantKey(record)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(record)
  }

  const kept = []
  const conflicts = []

  for (const [, group] of groups) {
    const distinct = [...new Set(group.map((r) => r.asin))]
    if (distinct.length === 1) {
      kept.push(group[0])
      continue
    }

    conflicts.push({
      sku: group[0].sku,
      variant: variantKey(group[0]),
      rows: group.map((r) => r.row),
      asins: group.map((r) => r.asin),
    })

    if (policy === 'skip') continue
    kept.push(policy === 'last' ? group[group.length - 1] : group[0])
  }

  return { records: kept, conflicts }
}

/* ── aggregation ────────────────────────────────────────────────────────── */

/**
 * { 货号: { "颜色|尺寸": "ASIN" } }
 *
 * Key order inside each product follows the sheet, because a stable order makes
 * the generated JSON diffable — a re-export that only adds rows shows up as
 * additions, not as a reshuffled blob.
 */
export function aggregate(records) {
  const bySku = {}
  for (const record of records) {
    if (!bySku[record.sku]) bySku[record.sku] = {}
    bySku[record.sku][variantKey(record)] = record.asin
  }
  return bySku
}

/** Split `"Black|M"` back into its two halves. Splits on the LAST pipe so a
 *  colour that contains one (`White|Blue|M`) still parses. */
export function splitVariantKey(key) {
  const text = String(key ?? '')
  const at = text.lastIndexOf('|')
  if (at === -1) return { colour: text, size: '' }
  return { colour: text.slice(0, at), size: text.slice(at + 1) }
}

/** Collect the option lists a product needs, in spec-key order. */
export function specsFromVariants(variantKeys, order = DEFAULT_SPEC_ORDER) {
  const specs = {}
  for (const type of order) specs[type] = []
  for (const key of variantKeys) {
    const { colour, size } = splitVariantKey(key)
    if (colour && !specs.Colour.includes(colour)) specs.Colour.push(colour)
    if (size && !specs.Size.includes(size)) specs.Size.push(size)
  }
  return specs
}

/**
 * Union of the current option list and the incoming one — append only.
 *
 * Never sorts, never rewrites an existing spelling, never removes, and never
 * introduces a spec *type* the product does not already have.
 *
 * That last rule is not cosmetic. A selection code writes one character per
 * spec type, and `specTypes = Object.keys(product.specs)` is what decides how
 * many characters a code has. Giving a one-size product a `Size: []` key would
 * lengthen every code ever issued for it and shift the quantity slot — the code
 * would still decode, to the wrong numbers.
 */
export function mergeSpecs(current, incoming, order = DEFAULT_SPEC_ORDER) {
  const specs = {}
  const added = {}
  const ignored = {}

  const existingTypes = Object.keys(current || {})
  // A brand-new product has no shape yet, so it gets the canonical one.
  // An existing product keeps exactly the shape it has.
  const types = existingTypes.length ? existingTypes : [...order]

  for (const type of types) {
    const before = Array.isArray(current?.[type]) ? current[type] : current?.[type] ? [current[type]] : []
    const list = [...before]
    const seen = new Set(list.map((value) => slug(value)))
    const fresh = []

    for (const raw of Array.isArray(incoming?.[type]) ? incoming[type] : []) {
      const value = fold(raw)
      if (!value) continue
      const key = slug(value)
      if (!key || seen.has(key)) continue
      seen.add(key)
      list.push(value)
      fresh.push(value)
    }

    specs[type] = list
    if (fresh.length) added[type] = fresh
  }

  // Incoming types the product has no slot for — reported so ops can add the
  // spec type by hand in /#/admin if the product really did grow a new axis.
  for (const type of Object.keys(incoming || {})) {
    if (types.includes(type)) continue
    const values = (Array.isArray(incoming[type]) ? incoming[type] : []).map(fold).filter(Boolean)
    if (values.length) ignored[type] = values
  }

  return { specs, added, ignored }
}

/* ── merging into what the database already has ─────────────────────────── */

/**
 * Additive merge of one 货号's variant map.
 *
 * `kept` counts the keys the sheet said nothing about — they are not in the
 * payload at all, so they stay exactly as they are. This is the "绝不删除原有
 * 变体" guarantee expressed as arithmetic, so the CLI can print it instead of
 * just promising it.
 */
export function mergeVariants(current, incoming) {
  const merged = { ...(current || {}) }
  let added = 0
  let updated = 0
  let unchanged = 0

  for (const [key, asin] of Object.entries(incoming || {})) {
    if (!(key in merged)) {
      merged[key] = asin
      added++
    } else if (merged[key] !== asin) {
      merged[key] = asin
      updated++
    } else {
      unchanged++
    }
  }

  const kept = Object.keys(current || {}).filter((key) => !(key in (incoming || {}))).length
  return { merged, added, updated, unchanged, kept }
}

/* ── product planning ───────────────────────────────────────────────────── */

/** `p007` → 7; anything else → 0. */
export function idNumber(id) {
  const match = /^p(\d+)$/.exec(String(id ?? ''))
  return match ? Number(match[1]) : 0
}

export function formatId(n) {
  return `p${String(n).padStart(3, '0')}`
}

/**
 * Decide which 货号 need a new product row.
 *
 * Existing 货号 are matched on `sku`, not on name — ops is free to rename a
 * product without breaking the import. Ids are handed out from
 * `max(existing) + 1` and the sequence is re-synced by the CLI afterwards, so
 * the next product created through /#/admin cannot collide.
 *
 * `hideNew` sets `hidden` on the rows this call CREATES and on nothing else.
 * It is a one-way door by design: the option is only read while building a
 * brand-new row, so an existing product can never be hidden by a batch run —
 * the `update` branch has no `hidden` in it at all, and the CLI's payload for
 * an existing 货号 is literally `{ specs }`. That asymmetry is the whole
 * guarantee: "上新时先藏起来" must never become "跑一次批量就把在卖的老货藏了".
 */
/* ── 读取：三种表格形态 ────────────────────────────────────────────────
 *
 * 1. 4 列平铺（老表）：货号 | asin | 颜色 | 尺寸
 * 2. 6 列平铺（DataWorks 导出）：再加 asin图片 | asin标题
 * 3. 6 列透视/阶梯（Excel 透视表导出）：每个字段单独占一行，向下继承
 *
 * 透视表的形状长这样（Sheet1）：
 *
 *     货号 | asin | 颜色 | 尺寸 | asin图片 | asin标题      ← 表头
 *     C8P408                                             ← A 列，只写一次
 *            B0H2YBM1ZN                                 ← B 列，一个 ASIN 一段
 *                    Burgundy                           ← C 列
 *                             S                         ← D 列
 *                                     https://…          ← E 列
 *                                             标题…       ← F 列
 *
 * 所以"一行一条记录"的行式解析对它一定失败（每行只有 1 个单元格有值）。
 * 这里先把表头找出来，再按"数据行里绝大多数只有 1 个非空单元格"判定阶梯形态。
 */

/** 透视表汇总残留：整行都是这个占位符，不是数据。 */
const PIVOT_BLANK = '(空白)'

/** 值是不是"空"：空串 / 空白符 / 透视表占位符 */
function isBlankCell(value) {
  const text = fold(value)
  return text === '' || text === PIVOT_BLANK
}

/**
 * 表头在第几行？透视表导出常带 1–3 行空行或标题行。
 * 找不到就当第 0 行（老行为），让调用方继续按列序强读。
 */
export function findHeaderRow(grid, hints = HEADER_HINTS) {
  const rows = Array.isArray(grid) ? grid : []
  const limit = Math.min(rows.length, 10)
  for (let i = 0; i < limit; i += 1) {
    const cells = (rows[i] || []).map((cell) => fold(cell).toLowerCase())
    const hits = cells.filter((cell) => hints.includes(cell)).length
    if (hits >= 2) return i
  }
  return 0
}

/**
 * 按表头名找列号。老表格（4 列）列序固定为 货号/ASIN/颜色/尺寸，
 * 但运营导出的表常把 ASIN 放最后（货号/颜色/尺寸/ASIN），
 * 按列序强读会把颜色当 ASIN，于是每行都报"ASIN 格式不对"。
 * 找到就用表头，找不到才退回原来的列序。
 */
const COLUMN_ALIASES = {
  sku: ['货号', '货品编号', '商品编码', '款号', 'sku'],
  /* 优先子 ASIN：亚马逊变体表里「父ASIN」是款式级，「子ASIN」才是颜色/尺码的。 */
  asin: ['子asin', '子 asin', 'asin', 'asin码', 'asin号'],
  colour: ['颜色', '颜色名称', 'colour', 'color'],
  size: ['尺寸', '尺码', 'size'],
  image: ['图片', '图片链接', '主图', 'image'],
  title: ['标题', '商品标题', '产品标题', 'title'],
  brand: ['品牌', 'brand'],
}

function columnIndex(header, key, fallback) {
  const names = COLUMN_ALIASES[key]
  const matches = (cell, name) => cell === name || cell.includes(name)

  /* ASIN 列有父子两列：先找「子ASIN」，并排除「父ASIN」。 */
  if (key === 'asin') {
    /* 优先「子 ASIN」；排除 parent_asin / 父ASIN —— 父 ASIN 是款式级，
     * 所有颜色尺码都一样，用它会让整个货号共用一个 ASIN。 */
    const child = header.findIndex((cell) => /子\s*asin/.test(cell))
    if (child >= 0) return child
    const exact = header.findIndex((cell) => cell === 'asin' || cell === 'asin码' || cell === 'asin号')
    if (exact >= 0) return exact
    const any = header.findIndex((cell) => matches(cell, 'asin') && !/父|parent/i.test(cell))
    return any >= 0 ? any : fallback
  }

  const index = header.findIndex((cell) => names.some((name) => matches(cell, name)))
  return index >= 0 ? index : fallback
}

/**
 * 判定形态：'tabular' | 'staircase'
 *
 * 只看表头下面 40 行、前 6 列：一行里有 2 个以上非空单元格 → 平铺；
 * 几乎每行只有 1 个 → 阶梯（透视表）。
 */
export function detectLayout(grid, headerRow = findHeaderRow(grid)) {
  const rows = Array.isArray(grid) ? grid : []
  let single = 0
  let multi = 0
  for (let i = headerRow + 1; i < rows.length && single + multi < 40; i += 1) {
    const filled = (rows[i] || []).slice(0, 6).filter((cell) => !isBlankCell(cell)).length
    if (filled === 0) continue
    if (filled === 1) single += 1
    else multi += 1
  }
  if (!single && !multi) return 'tabular'
  return single > multi ? 'staircase' : 'tabular'
}

/**
 * 阶梯（透视）形态 → 记录。
 *
 * 继承规则：A 列更新"当前货号"；B 列开一条新记录；C/D/E/F 绑到当前记录。
 * 同一行同时出现多个字段也照常绑定（有些透视表把 图片+标题 放在尺寸同一行）。
 */
export function readStaircase(grid, { headerRow = findHeaderRow(grid) } = {}) {
  const rows = Array.isArray(grid) ? grid : []
  const records = []
  const rejected = []
  let blankRows = 0
  let sku = ''
  let current = null

  const flush = () => {
    if (!current) return
    const missing = []
    if (!current.sku) missing.push('货号')
    if (!current.colour) missing.push('颜色')
    if (!current.size) missing.push('尺寸')
    if (missing.length) {
      rejected.push({
        row: current.row,
        reason: `空字段：${missing.join('、')}`,
        cells: [current.sku, current.asin],
      })
    } else {
      records.push(current)
    }
    current = null
  }

  for (let i = headerRow + 1; i < rows.length; i += 1) {
    const row = rows[i] || []
    const cells = row.slice(0, 6).map((cell) => fold(cell))
    const filled = cells
      .map((cell, index) => ({ index, cell }))
      .filter((entry) => !isBlankCell(entry.cell))

    if (!filled.length) {
      blankRows += 1
      continue
    }

    for (const { index, cell } of filled) {
      if (index === 0) {
        flush()
        sku = cell
        continue
      }
      if (index === 1) {
        flush()
        const asin = cell.toUpperCase()
        const valid = ASIN_SHAPE.test(asin)
        current = {
          row: i + 1,
          sku,
          asin: valid ? asin : '',
          asinRaw: cell,
          asinValid: valid,
          colour: '',
          size: '',
          image: '',
          title: '',
          brand: '',
        }
        continue
      }
      if (!current) continue
      if (index === 2 || index === 3) {
        /* 上一个 ASIN 已有完整颜色+尺码，又来新的颜色/尺码却没 ASIN：
         * 这是下一行漏填，不能挂到旧 ASIN 上（否则一个 ASIN 对应两个变体）。 */
        if (current && current.colour && current.size) {
          flush()
          current = {
            row: i + 1,
            sku,
            asin: '',
            asinRaw: '',
            asinValid: false,
            colour: '',
            size: '',
            image: '',
            title: '',
            brand: '',
          }
        }
        if (index === 2) current.colour = cell
        else current.size = cell
      }
      else if (index === 4 && /^https?:\/\//i.test(cell)) current.image = cell
      else if (index === 5) current.title = cell
      else if (index === 6) current.brand = cell
    }
  }

  flush()

  return { records, rejected, blankRows }
}

/**
 * 统一入口：自动判别形态，返回与 `readTable` 同形状的结果（多出 layout/headerRow）。
 *
 * 记录形状在行式解析之上多了 `image` / `title` 两个字段 —— 老表没有这两列时
 * 就是空串，导入时按"没有图片/标题"处理。
 */
export function readSheet(grid, { allowMissingAsin = true, layout } = {}) {
  const rows = Array.isArray(grid) ? grid : []
  const headerRow = findHeaderRow(rows)
  const header = (rows[headerRow] || []).map((cell) => fold(cell).toLowerCase())
  const headerLooksRight = header.some((cell) => HEADER_HINTS.includes(cell))
  const decided = layout || detectLayout(rows, headerRow)

  if (decided === 'staircase') {
    const parsed = readStaircase(rows, { headerRow })
    return { layout: 'staircase', headerRow, header, headerLooksRight, ...parsed }
  }

  const records = []
  const rejected = []
  let blankRows = 0
  /* 合并单元格：货号/标题/图片只写在第一行，下面为空 —— 向下继承。 */
  let lastSku = ''
  let lastTitle = ''
  let lastImage = ''

  for (let i = headerRow + 1; i < rows.length; i += 1) {
    const row = rows[i] || []
    /* 列序优先按表头找：运营的表常是 货号/颜色/尺寸/ASIN，
     * 强读第 2 列会把颜色当 ASIN（每行都报格式错）。 */
    const col = {
      sku: columnIndex(header, 'sku', 0),
      asin: columnIndex(header, 'asin', 1),
      colour: columnIndex(header, 'colour', 2),
      size: columnIndex(header, 'size', 3),
      image: columnIndex(header, 'image', 4),
      title: columnIndex(header, 'title', 5),
      brand: columnIndex(header, 'brand', 6),
    }
    const cells = [col.sku, col.asin, col.colour, col.size].map((index) => fold(row[index]))
    const rowImage = /^https?:\/\//i.test(fold(row[col.image])) ? fold(row[col.image]) : ''
    const rowTitle = fold(row[col.title])
    /* 品牌列可能被误认成图片列（表头缺失时会回退到第 7 列）：
   * 单元格是 URL 时绝不能当成品牌，否则整批都会被判成"别的品牌"。 */
  const brandCell = fold(row[col.brand])
  const brand = /^https?:\/\//i.test(brandCell) ? '' : brandCell

    /* 合并单元格：当前行有变体数据但没写货号/标题/图片 → 沿用上一行。 */
    const hasVariantData = cells.slice(1).some((cell) => !isBlankCell(cell))
    const skuCell = cells[0] || (hasVariantData ? lastSku : '')
    /* 图片只在「合并单元格的续行」里继承：这一行没有自己的货号，才沿用上一行。
   * 有货号但图片列写 '-' / 空，就是这个颜色确实没给图 —— 不能拿上一行的图，
   * 否则会串到别的颜色（粉色变成上一行的白色/蓝色）。 */
  /* 图片不继承：每行只认自己的链接；颜色图在聚合时取该颜色第一个非空链接。 */
  const image = rowImage
    /* 标题也只给合并单元格的续行继承：有货号但标题空，就保留空。 */
    /* 标题为空（合并单元格常见）就用货号，不再沿用上一行。 */
    const title = rowTitle || skuCell
    if (cells[0]) lastSku = cells[0]
    if (rowImage) lastImage = rowImage
    if (rowTitle) lastTitle = rowTitle

    if (cells.every((cell) => isBlankCell(cell)) && !image && !title) {
      blankRows += 1
      continue
    }

    const [, rawAsin, colour, rawSize] = cells
const sku = skuCell
    const size = rawSize
    const missing = []
    if (!sku || sku === PIVOT_BLANK) missing.push('货号')
    if (!colour || colour === PIVOT_BLANK) missing.push('颜色')
    if (!size || size === PIVOT_BLANK) missing.push('尺寸')

    if (missing.length) {
      rejected.push({ row: i + 1, reason: `空字段：${missing.join('、')}`, cells })
      continue
    }

    const asin = rawAsin && rawAsin !== PIVOT_BLANK ? normaliseAsinCell(rawAsin) : ''
    const asinValid = !asin || ASIN_SHAPE.test(asin)
    if (!asin && !allowMissingAsin) {
      rejected.push({ row: i + 1, reason: '缺少 ASIN', cells })
      continue
    }

    records.push({
      row: i + 1,
      sku,
      asin: asinValid ? asin : '',
      asinRaw: rawAsin,
      asinValid,
      colour,
      size,
      image,
      title,
      brand,
    })
  }

  return { layout: 'tabular', headerRow, header, headerLooksRight, records, rejected, blankRows }
}

export function planProducts(
  dbProducts,
  bySku,
  { order = DEFAULT_SPEC_ORDER, hideNew = false, meta = {}, placeAtTop = false } = {},
) {
  const list = Array.isArray(dbProducts) ? dbProducts : []
  const bySkuIndex = new Map()
  let maxId = 0
  let maxSort = -1
  let minSort = Number.POSITIVE_INFINITY

  for (const product of list) {
    if (product.sku) bySkuIndex.set(product.sku, product)
    maxId = Math.max(maxId, idNumber(product.id))
    maxSort = Math.max(maxSort, Number(product.sort_order) || 0)
    minSort = Math.min(minSort, Number(product.sort_order) || 0)
  }

  const brandSortBounds = new Map()
  for (const product of list) {
    const brand = String(product.brand_id || '').trim()
    if (!brand) continue
    const value = Number(product.brand_sort) || 0
    const bound = brandSortBounds.get(brand) || { min: Infinity, max: -Infinity }
    bound.min = Math.min(bound.min, value)
    bound.max = Math.max(bound.max, value)
    brandSortBounds.set(brand, bound)
  }

  const create = []
  const update = []
  let nextId = maxId + 1

  for (const [sku, variants] of Object.entries(bySku)) {
    const existing = bySkuIndex.get(sku)
    const incoming = specsFromVariants(Object.keys(variants), order)

    if (existing) {
      const { specs, added, ignored } = mergeSpecs(existing.specs, incoming, order)
      /* `ignored` rides along so a caller can say "this product spells the
         axis `Color`, so your 颜色 column went nowhere" instead of writing a
         spec type the product does not have. */
      update.push({ product: existing, specs, added, ignored })
      continue
    }

    /* 表格里带了标题/图片就用它们上新：名字已经洗过（见 utils/importTitle.js），
     * 图片按颜色存成 `variant_images.Colour`，和编辑器里的形状完全一致。 */
    const info = meta[sku] || {}
    const images = info.images && Object.keys(info.images).length ? { ...info.images } : {}
    create.push({
      id: formatId(nextId++),
      sku,
      name: info.name || sku,
      category: 'Uncategorised',
      image: info.image || './placeholders/placeholder.svg',
      specs: incoming,
      variantImages: Object.keys(images).length ? { Colour: images } : {},
      /* 新商品的品牌：来自表格第 7 列或导入弹窗的选择（见 bulkImport 的 meta）。 */
      ...(info.brandId ? { brandId: info.brandId } : {}),
      hidden: Boolean(hideNew),
      tag: '',
      /* 放在商品库最顶部时用递减的负数序号，始终排在最前。 */
      sort_order: placeAtTop
        ? (Number.isFinite(minSort) ? minSort : 0) - create.length - 1
        : maxSort + create.length + 1,
      variantCount: Object.keys(variants).length,
    })
  }

  /* 放在最顶部：按「表格顺序」从上到下排，所以第一行要拿到最小序号。 */
  if (placeAtTop && create.length) {
    const base = Number.isFinite(minSort) ? minSort : 0
    create.forEach((row, index) => {
      row.sort_order = base - (create.length - index)
    })
  }

  /* 品牌商品库按 brand_sort 排：新商品也要写，才能按「放最顶」落在品牌最前。 */
  const totals = new Map()
  for (const row of create) {
    const brand = String(row.brandId || '').trim()
    totals.set(brand, (totals.get(brand) || 0) + 1)
  }
  const seenBrand = new Map()
  for (const row of create) {
    const brand = String(row.brandId || '').trim()
    if (!brand) continue
    const bound = brandSortBounds.get(brand) || { min: Infinity, max: -Infinity }
    const index = seenBrand.get(brand) || 0
    seenBrand.set(brand, index + 1)
    const total = totals.get(brand) || 1
    row.brandSort = placeAtTop
      ? (Number.isFinite(bound.min) ? bound.min : 0) - (total - index)
      : (Number.isFinite(bound.max) ? bound.max : 0) + 1 + index
  }

  return { create, update, nextId }
}
