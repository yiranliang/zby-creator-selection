import { readFileSync, writeFileSync } from 'node:fs'

const p = 'src/utils/presence.js'
let t = readFileSync(p, 'utf8')

const clientId = [
  '',
  '/* 每个标签页一个唯一 key。之前用邮箱当 key，同一账号开两个窗口会互相覆盖，',
  ' * 于是"别人正在编辑"永远看不到。 */',
  'export const PRESENCE_SELF_ID =',
  '  typeof crypto !== \'undefined\' && crypto.randomUUID',
  '    ? crypto.randomUUID()',
  '    : \'client-\' + Math.random().toString(36).slice(2) + \'-\' + Date.now()',
  '',
].join('\n')

if (!t.includes('PRESENCE_SELF_ID')) {
  t = t.replace("const CHANNEL = 'admin-presence'", "const CHANNEL = 'admin-presence'" + clientId)
}

t = t.replace(
  "        email: String(meta?.email || key || ''),",
  "        id: String(key || ''),\n        email: String(meta?.email || ''),",
)

t = t.replace("{ config: { presence: { key: email } } }", "{ config: { presence: { key: PRESENCE_SELF_ID } } }")

writeFileSync(p, t, 'utf8')
console.log('presence patched:', t.includes('PRESENCE_SELF_ID'), t.includes('id: String(key'))
