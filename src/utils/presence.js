import { useEffect, useState } from 'react'
import { isConfigured, requireClient } from '../lib/supabase.js'

/**
 * 后台在线状态（Supabase Realtime Presence）
 * ─────────────────────────────────────────
 * 不写数据库：关掉标签页就自动消失，不会留下"僵尸锁"。
 * 每个人 track 自己的邮箱、名字、正在编辑的货号；其他人读 presenceState。
 *
 * 用法：
 *   const peers = useAdminPresence({ email })     // 组件里订阅
 *   trackPresence({ editingSku: 'H5N849' })       // 打开编辑器时
 *   trackPresence({ editingSku: null })           // 关闭时
 */

const CHANNEL = 'admin-presence'
/* 每个标签页一个唯一 key。之前用邮箱当 key，同一账号开两个窗口会互相覆盖，
 * 于是"别人正在编辑"永远看不到。 */
export const PRESENCE_SELF_ID =
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'client-' + Math.random().toString(36).slice(2) + '-' + Date.now()


let channel = null
let myMeta = {}
let listeners = new Set()
let peers = []

/* 每个账号固定一个颜色：同一邮箱永远同一个色，刷新/重进都不变。
 * 取的是深一点的色阶，放在白底上做文字/描边都够对比。 */
const COLORS = [
  '#059669', // emerald
  '#0284c7', // sky
  '#7c3aed', // violet
  '#db2777', // pink
  '#ea580c', // orange
  '#0891b2', // cyan
  '#4f46e5', // indigo
  '#b45309', // amber
  '#be123c', // rose
  '#15803d', // green
]

export function colorOf(email) {
  const key = String(email || '').trim().toLowerCase()
  let hash = 0
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) % 100000
  return COLORS[hash % COLORS.length]
}

export function displayName(email) {
  const raw = String(email || '').trim()
  if (!raw) return ''
  return raw.includes('@') ? raw.split('@')[0] : raw
}

function publish() {
  listeners.forEach((fn) => fn(peers))
}

function flatten(state) {
  const out = []
  for (const [key, metas] of Object.entries(state || {})) {
    for (const meta of metas || []) {
      out.push({
        id: String(key || ''),
        email: String(meta?.email || ''),
        name: displayName(meta?.email || key || ''),
        editingSku: meta?.editingSku ? String(meta.editingSku) : '',
        page: String(meta?.page || ''),
        batchCount: Number(meta?.batchCount) || 0,
        brand: String(meta?.brand || ''),
      })
    }
  }
  return out
}

export function trackPresence(patch = {}) {
  myMeta = { ...myMeta, ...patch }
  if (!channel) return
  channel.track(myMeta).catch(() => {})
}

export function useAdminPresence({ email }) {
  const [list, setList] = useState(peers)

  useEffect(() => {
    setList(peers)
    listeners.add(setList)
    return () => listeners.delete(setList)
  }, [])

  useEffect(() => {
    if (!isConfigured || !email) return undefined
    const client = requireClient()
    const ch = client.channel(CHANNEL, { config: { presence: { key: PRESENCE_SELF_ID } } })

    const sync = () => {
      peers = flatten(ch.presenceState())
      publish()
    }

    ch.on('presence', { event: 'sync' }, sync)
      .on('presence', { event: 'join' }, sync)
      .on('presence', { event: 'leave' }, sync)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          myMeta = { email, name: displayName(email), ...myMeta }
          ch.track(myMeta).catch(() => {})
          sync()
        }
      })

    channel = ch
    return () => {
      ch.unsubscribe()
      if (channel === ch) channel = null
      peers = []
      publish()
    }
  }, [email])

  return list
}


/** 只订阅模块里已经同步好的在线列表（channel 由 AdminLayout 建立）。 */
export function usePresencePeers() {
  const [list, setList] = useState(peers)
  useEffect(() => {
    setList(peers)
    listeners.add(setList)
    return () => listeners.delete(setList)
  }, [])
  return list
}
