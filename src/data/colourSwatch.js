/**
 * 颜色名 → 色卡
 * ─────────────
 * 左侧栏的色块用**固定色卡**（参考图那种纯色方块），不拿商品图去裁 —— 商品图
 * 里是模特和背景，裁出来既不是"颜色"，也不统一。
 *
 * 键一律小写、去空格；`colourHex()` 会做归一化，所以 `Dark Green` /
 * `dark-green` / `DARK  GREEN` 都能命中。表里没有的颜色退回中性灰，
 * 但 title 里仍然显示真实颜色名，运营能看出是哪个。
 */
const SWATCHES = {
  black: '#000000',
  white: '#ffffff',
  'off white': '#f5f1e8',
  cream: '#f0e6d2',
  beige: '#e8dcc0',
  ivory: '#f7f3e8',
  khaki: '#c3b091',
  camel: '#c19a6b',
  brown: '#8a5a3b',
  'dark brown': '#5b3a25',
  coffee: '#6f4e37',
  grey: '#8c8c8c',
  gray: '#8c8c8c',
  'light grey': '#c9c9c9',
  'dark grey': '#4d4d4d',
  silver: '#c0c0c0',
  blue: '#1f5fd8',
  'light blue': '#8fc3e8',
  'sky blue': '#87ceeb',
  'dark blue': '#1b2a6b',
  navy: '#1f2a5a',
  'royal blue': '#2455c3',
  teal: '#1f7a7a',
  green: '#1f9d4e',
  'dark green': '#1c4b32',
  'light green': '#a8d5a0',
  olive: '#6b7a2f',
  mint: '#b6e3c9',
  orange: '#f57c1f',
  'burnt orange': '#c05a1f',
  pink: '#f7c5cf',
  'hot pink': '#e83e8c',
  'light pink': '#fbe0e4',
  rose: '#d98a9a',
  purple: '#8e44c9',
  lavender: '#c8b6e8',
  violet: '#6b3fa0',
  red: '#e01b1b',
  'wine red': '#7b1e2b',
  burgundy: '#6d1f2c',
  'rose red': '#c2185b',
  yellow: '#f5d90a',
  mustard: '#d1a02a',
}

function normalise(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 颜色名 → `#rrggbb`（未知颜色给中性灰） */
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
  return hit ? SWATCHES[hit] : '#c9c9c9'
}
