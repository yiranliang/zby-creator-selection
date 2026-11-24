import { decodeCode, CODE_PREFIX, LEGACY_CODE_PREFIXES } from '../src/utils/code.js'

const legacy = 'sdm-7.guest.s31Q,1Q,2L,2L,2L,2X,2X,2X,3K,3K,3K,43,43,6E,6E.n.JB3gQWTdrmNB02._.1xTsQ3.eqOCgLHw'

const cases = [
  ['正常老码 sdm-', legacy],
  ['缺横线 sdm7', legacy.replace('sdm-', 'sdm')],
  ['全角横线 sdm－', legacy.replace('sdm-', 'sdm－')],
  ['en dash sdm–', legacy.replace('sdm-', 'sdm–')],
  ['zby- 前缀老码', legacy.replace('sdm-', 'zby-')],
  ['aoysky- 前缀老码', legacy.replace('sdm-', 'aoysky-')],
]

console.log('当前前缀:', CODE_PREFIX, '| 兼容:', LEGACY_CODE_PREFIXES.join(', '))
for (const [label, code] of cases) {
  const out = decodeCode(code)
  console.log(
    `${label}: ${out.ok ? `ok (${out.items.length} 行)` : `失败 → ${out.error}`}`,
  )
}
