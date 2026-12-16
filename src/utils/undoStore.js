import { useSyncExternalStore } from 'react'

/**
 * 最近一次可撤销操作。只保留一条：批量操作做完后显示 20 秒，
 * 再点「撤销」时用快照里的字段值写回。
 */
let current = null
const listeners = new Set()

function notify() {
  listeners.forEach((listener) => listener())
}

export function pushUndo(entry) {
  current = { ...entry, at: Date.now() }
  notify()
}

export function getUndo() {
  return current
}

export function clearUndo() {
  if (!current) return
  current = null
  notify()
}

export function subscribeUndo(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useUndo() {
  return useSyncExternalStore(subscribeUndo, getUndo, getUndo)
}
