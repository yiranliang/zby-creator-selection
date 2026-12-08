/**
 * 商品名清洗（导入用）
 * ═══════════════════
 *
 * 内部看板导出的 `asin标题` 是**亚马逊 listing 标题**，不是商品名：
 *
 *   "Saodimallsu Womens Striped Zip Up Sweaters Mock Neck 2026 Fall Trendy
 *    Casual Long Sleeve Loose Fit Knit Cardigan Tops Pink"
 *
 * 这里把它洗成货架上能用的短名：
 *
 *   1. 去掉开头的品牌词（`Saodimallsu`）
 *   2. 去掉开头的人群词（`Womens` / `Men` / `Kids` / `Girls` …）
 *   3. 去掉**末尾的颜色标签** —— 只认本货号在本表里出现过的颜色，
 *      且长词优先（`Brick Red` 先于 `Red`），避免误伤 `Black Friday` 这类词
 *   4. 去掉末尾的尺码标签（`S` / `XL` / `2XL` …），只在剥完还剩 ≥3 个词时
 *   5. 清掉末尾的 `- , | / ·` 与多余空格
 *   6. 截断到 120 字符（按词边界）
 *
 * 每一步剥掉了什么都会返回（`stripped`），导入预览要靠它让运营核对。
 */

export const MAX_NAME_LENGTH = 120

/** 默认品牌词；调用方可以传 `brand` 覆盖（`BRAND_NAME`）。 */
export const DEFAULT_BRAND = 'Saodimallsu'

/** 人群词：出现在品牌之后、款式之前，货架名字里不需要。 */
export const AUDIENCE_WORDS = [
  'women',
  'womens',
  "women's",
  'woman',
  'ladies',
  'lady',
  'men',
  'mens',
  "men's",
  'man',
  'girl',
  'girls',
  'boy',
  'boys',
  'kid',
  'kids',
  'baby',
  'babies',
  'unisex',
  'teen',
  'teens',
  'juniors',
  'junior',
]

const TRAILING_JUNK = /[\s\-–—_.,;:|/+·]+$/
const LEADING_JUNK = /^[\s\-–—_.,;:|/+·]+/
const SIZE_TOKEN = /^(xxs|xs|s|m|l|xl|xxl|xxxl|[2-6]xl|[2-6]x)$/i

function words(text) {
  return String(text ?? '')
    .replace(/[\ufeff\u00a0\u3000\u200b\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

function join(parts) {
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * 末尾是不是这个颜色？颜色可能是多个词（`Brick Red`）。
 * 比较时忽略大小写，并允许颜色本身的标点差异（`Blue&yellow` vs `Blue & Yellow`）。
 */
function endsWithPhrase(parts, phrase) {
  const target = words(phrase)
  if (!target.length || target.length > parts.length) return false
  const tail = parts.slice(parts.length - target.length)
  const normalise = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
  return normalise(join(tail)) === normalise(join(target))
}

/**
 * @param {string} rawTitle 表格里的 asin标题
 * @param {{ colours?: string[], sizes?: string[], brand?: string }} [options]
 *   colours = 本货号在本表里出现过的颜色（不是全局别名表 —— 表里写什么就是什么）
 * @returns {{ name: string, stripped: string[] }}
 */
export function cleanProductName(
  rawTitle,
  {
    colours = [],
    sizes = [],
    brand = DEFAULT_BRAND,
    stripBrand = true,
    stripAudience = true,
    stripNumbers = false,
  } = {},
) {
  const stripped = []
  let parts = words(rawTitle).map((word) => word.replace(LEADING_JUNK, ''))

  if (!parts.length) return { name: '', stripped }

  /* ── 1. 品牌词 ── */
  const brandWords = stripBrand ? words(brand) : []
  const head = parts.slice(0, brandWords.length)
  const sameBrand =
    brandWords.length > 0 &&
    head.length === brandWords.length &&
    head.join(' ').toLowerCase() === brandWords.join(' ').toLowerCase()
  if (sameBrand) {
    stripped.push(join(head))
    parts = parts.slice(brandWords.length)
  }

  /* ── 2. 人群词（可能连续多个） ── */
  if (stripAudience) {
    const audience = new Set(AUDIENCE_WORDS.map((word) => word.toLowerCase()))
    while (parts.length > 1 && audience.has(parts[0].toLowerCase().replace(/[^a-z']/g, ''))) {
      stripped.push(parts[0])
      parts = parts.slice(1)
    }
  }

  /* ── 2b. 纯数字词（年份、款号等） ── */
  if (stripNumbers && parts.length > 1) {
    const kept = parts.filter((part) => !/^\d+$/.test(part))
    if (kept.length) {
      stripped.push(...parts.filter((part) => /^\d+$/.test(part)))
      parts = kept
    }
  }

  /* ── 3. 末尾颜色标签（长词优先，可能连续多个） ── */
  const colourList = [...new Set(colours.map((name) => String(name || '').trim()).filter(Boolean))].sort(
    (a, b) => words(b).length - words(a).length,
  )
  let changed = true
  while (changed && parts.length > 3) {
    changed = false
    for (const colour of colourList) {
      if (endsWithPhrase(parts, colour)) {
        const length = words(colour).length
        stripped.push(join(parts.slice(parts.length - length)))
        parts = parts.slice(0, parts.length - length)
        changed = true
        break
      }
    }
  }

  /* ── 4. 末尾尺码标签（剥完仍要 ≥3 个词） ── */
  changed = true
  while (changed && parts.length > 3) {
    changed = false
    const last = parts[parts.length - 1]
    const looksLikeSize = SIZE_TOKEN.test(last.replace(/[^a-z0-9]/gi, ''))
    const isDeclared = sizes.some(
      (size) => String(size || '').trim().toLowerCase() === last.toLowerCase(),
    )
    if (looksLikeSize || isDeclared) {
      stripped.push(last)
      parts = parts.slice(0, -1)
      changed = true
    }
  }

  /* ── 5. 收尾 ── */
  let name = join(parts).replace(TRAILING_JUNK, '').replace(LEADING_JUNK, '')

  /* ── 6. 截断（按词边界，避免半截单词） ── */
  if (name.length > MAX_NAME_LENGTH) {
    const cut = name.slice(0, MAX_NAME_LENGTH)
    const space = cut.lastIndexOf(' ')
    name = `${(space > 40 ? cut.slice(0, space) : cut).replace(TRAILING_JUNK, '')}…`
  }

  return { name, stripped }
}
