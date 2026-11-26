/**
 * 手机端下拉刷新
 * ─────────────
 * 只在触屏 + 页面已在顶部时生效：手指下滑超过阈值后松手触发 `onRefresh`。
 * 桌面端完全不渲染（不监听事件），避免和鼠标拖拽/选择冲突。
 */
import { useEffect, useRef, useState } from 'react'

const THRESHOLD = 70
const MAX_PULL = 110

export default function PullToRefresh({ onRefresh }) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const startY = useRef(null)
  const active = useRef(false)

  useEffect(() => {
    const isTouch = window.matchMedia('(pointer: coarse)').matches
    if (!isTouch || typeof onRefresh !== 'function') return undefined

    const onStart = (event) => {
      if (window.scrollY > 0 || busy) return
      startY.current = event.touches[0]?.clientY ?? null
      active.current = Boolean(startY.current)
    }

    const onMove = (event) => {
      if (!active.current || startY.current === null) return
      const delta = (event.touches[0]?.clientY ?? 0) - startY.current
      if (delta <= 0) {
        setPull(0)
        return
      }
      /* 阻尼：越往下越难拉，手感接近原生 */
      setPull(Math.min(MAX_PULL, delta * 0.5))
    }

    const onEnd = async () => {
      if (!active.current) return
      const reached = pull >= THRESHOLD * 0.5
      active.current = false
      startY.current = null
      setPull(0)
      if (!reached) return
      setBusy(true)
      try {
        await onRefresh()
      } finally {
        setBusy(false)
      }
    }

    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)

    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [onRefresh, busy, pull])

  if (!pull && !busy) return null

  return (
    <div
      aria-hidden="true"
      className="ds-ptr-bar pointer-events-none fixed inset-x-0 top-[var(--site-nav-h,0px)] z-30 flex items-start justify-center"
      style={{ height: busy ? 48 : Math.max(pull, 24), opacity: pull || busy ? 1 : 0 }}
    >
      <span
        className={`mt-2 inline-flex h-8 w-8 items-center justify-center rounded-full border border-charcoal/15 bg-white shadow-sm ${
          busy ? 'animate-spin' : ''
        }`}
        style={{ transform: busy ? undefined : `rotate(${pull * 4}deg)` }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 text-charcoal/60">
          <path d="M12 5v14M5 12l7 7 7-7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </div>
  )
}
