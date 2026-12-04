/**
 * 颜色名 → 色卡
 * ─────────────
 * 左侧栏 / 商品卡片的色块用**固定色卡**（纯色块或 CSS 图案），不拿商品图去裁。
 *
 * 三段规则：
 *   1. 纯色：能命中色表 → 真实 hex；
 *   2. 图案色（Floral / Plaid / Stripe / Leopard …）→ 用 CSS 图案示意，
 *      base / accent 从名字里能识别到的颜色取；
 *   3. 表里没有的纯色（Mauve / Taupe …）→ 名字 hash 出一个稳定的低饱和色，
 *      不会再出现"一整排灰块"。
 */

const SWATCHES = {
  black: '#000000',
  white: '#ffffff',
  'off white': '#f5f1e8',
  cream: '#f0e6d2',
  beige: '#e8dcc0',
  ivory: '#f7f3e8',
  oatmeal: '#e9e0cf',
  sand: '#ded0b8',
  stone: '#cfc7ba',
  khaki: '#c3b091',
  camel: '#c19a6b',
  tan: '#c9a06a',
  brown: '#8a5a3b',
  chocolate: '#5c3a21',
  'dark brown': '#5b3a25',
  coffee: '#6f4e37',
  taupe: '#a89a8b',
  grey: '#8c8c8c',
  gray: '#8c8c8c',
  charcoal: '#3f3f3f',
  'light grey': '#c9c9c9',
  'dark grey': '#4d4d4d',
  silver: '#c0c0c0',
  blue: '#1f5fd8',
  'light blue': '#8fc3e8',
  'sky blue': '#87ceeb',
  'dark blue': '#1b2a6b',
  navy: '#1f2a5a',
  'royal blue': '#2455c3',
  'denim blue': '#4a6d94',
  'baby blue': '#bcd9ea',
  azure: '#3a8fd6',
  teal: '#1f7a7a',
  green: '#1f9d4e',
  sage: '#b2bfa0',
  olive: '#6b7a2f',
  mint: '#b6e3c9',
  'dark green': '#1c4b32',
  'light green': '#a8d5a0',
  'forest green': '#2f4f3a',
  orange: '#f57c1f',
  terracotta: '#c96f4a',
  'burnt orange': '#c05a1f',
  coral: '#f08080',
  apricot: '#f3c19a',
  peach: '#f5d0b8',
  pink: '#f7c5cf',
  'hot pink': '#e83e8c',
  'light pink': '#fbe0e4',
  'dusty rose': '#c9a9a6',
  'dusty pink': '#d9b0b0',
  rose: '#d98a9a',
  mauve: '#b08d9b',
  purple: '#8e44c9',
  lavender: '#c8b6e8',
  lilac: '#c3b0d6',
  violet: '#6b3fa0',
  plum: '#6b3b5a',
  red: '#e01b1b',
  'wine red': '#7b1e2b',
  burgundy: '#6d1f2c',
  'rose red': '#c2185b',
  maroon: '#5c1f22',
  yellow: '#f5d90a',
  lemon: '#f2e27a',
  mustard: '#d1a02a',
}

/** 图案关键词：命中就画图案，不再当纯色。顺序即优先级。 */
const PATTERNS = [
  { pattern: 'tie-dye', test: /tie[\s-]?dye/ },
  { pattern: 'leopard', test: /leopard|cheetah|animal\s*print/ },
  { pattern: 'plaid', test: /plaid|check(ed)?|gingham|tartan|checker/ },
  { pattern: 'stripe', test: /stripe|striped|stripey/ },
  { pattern: 'floral', test: /floral|flower|botanical/ },
  { pattern: 'dot', test: /polka|dot|cachemere/ },
  { pattern: 'print', test: /print|pattern|graphic|paisley|abstract|toile/ },
]

function normalise(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 名字 → hsl 稳定色（未知纯色用，避免一片灰） */
function hashHex(name) {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 360
  const hue = hash
  return `hsl(${hue} 22% 62%)`
}

export function colourHex(name) {
  const key = normalise(name)
  if (SWATCHES[key]) return SWATCHES[key]

  /* `red&green` / `red/green` 这类拼色：取第一个能识别的词 */
  const parts = key.split(/[&/+,]| and /).map((part) => part.trim())
  for (const part of parts) {
    if (SWATCHES[part]) return SWATCHES[part]
  }

  /* 包含关系兜底：`dark green` 命中 `green` */
  const hit = Object.keys(SWATCHES).find((candidate) => key.includes(candidate))
  if (hit) return SWATCHES[hit]

  /* 图案色：从名字里找底色，找不到就给中性米色 */
  if (PATTERNS.some((entry) => entry.test.test(key))) {
    const words = key.split(/\s+/)
    for (const word of words) {
      if (SWATCHES[word]) return SWATCHES[word]
    }
    return '#d8d2c6'
  }

  return hashHex(key || 'colour')
}

function patternOf(name) {
  const key = normalise(name)
  return PATTERNS.find((entry) => entry.test.test(key))?.pattern || ''
}

/** 图案的底色 / 花纹色：优先取名字里能识别到的颜色 */
function tonesFor(name) {
  const key = normalise(name)
  const parts = key.split(/[&/+,]| and /).map((part) => part.trim())
  const found = []
  for (const part of parts) {
    if (SWATCHES[part]) found.push(SWATCHES[part])
  }
  if (!found.length) {
    for (const word of key.split(/\s+/)) {
      if (SWATCHES[word]) found.push(SWATCHES[word])
    }
  }
  if (!found.length) {
    const hit = Object.keys(SWATCHES).find((candidate) => key.includes(candidate))
    if (hit) found.push(SWATCHES[hit])
  }
  const base = found[0] || '#e7ddcd'
  const accent = found[1] || 'rgba(0,0,0,0.28)'
  return { base, accent }
}

/**
 * 色块的 CSS（给 `style` 用）。
 * 纯色 → background-color；图案 → 多层 gradient 拼出来。
 */
export function colourSwatchStyle(name) {
  const pattern = patternOf(name)
  if (!pattern) return { backgroundColor: colourHex(name) }

  const { base, accent } = tonesFor(name)

  switch (pattern) {
    case 'stripe':
      return {
        backgroundColor: base,
        backgroundImage: `repeating-linear-gradient(45deg, transparent 0 3px, ${accent} 3px 6px)`,
      }
    case 'plaid':
      return {
        backgroundColor: base,
        backgroundImage: `repeating-linear-gradient(0deg, ${accent} 0 2px, transparent 2px 8px), repeating-linear-gradient(90deg, ${accent} 0 2px, transparent 2px 8px)`,
      }
    case 'floral':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(circle at 30% 30%, ${accent} 0 1.5px, transparent 2px), radial-gradient(circle at 70% 65%, ${accent} 0 1.5px, transparent 2px), radial-gradient(circle at 55% 20%, ${accent} 0 1px, transparent 1.5px)`,
      }
    case 'dot':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(${accent} 1.2px, transparent 1.4px)`,
        backgroundSize: '6px 6px',
      }
    case 'leopard':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(ellipse at 30% 30%, ${accent} 0 2px, transparent 2.5px), radial-gradient(ellipse at 70% 60%, ${accent} 0 1.8px, transparent 2.2px), radial-gradient(ellipse at 45% 80%, ${accent} 0 1.5px, transparent 2px)`,
      }
    case 'tie-dye':
      return {
        backgroundImage: `radial-gradient(circle at 30% 30%, ${accent} 0 40%, transparent 60%), radial-gradient(circle at 75% 70%, ${accent} 0 35%, transparent 55%), ${base}`,
      }
    default:
      return {
        backgroundColor: base,
        backgroundImage: `repeating-linear-gradient(135deg, transparent 0 4px, ${accent} 4px 5px)`,
      }
  }
}

/** 给纯文字场景（例如导出）用：图案色返回一个中性 hex */
export function swatchLabel(name) {
  const pattern = patternOf(name)
  return pattern ? `pattern:${pattern}` : colourHex(name)
}
