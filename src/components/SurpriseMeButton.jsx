/**
 * Surprise Me 悬浮入口
 * ───────────────────
 * - 首次出现：弹跳 3 次 + 粒子微光（1.5s 后淡出）
 * - 之后：每 13s 轻弹一次（不重复粒子）
 * - 用户点 X 关闭：本会话内不再出现（内存态，刷新即恢复）
 * - 进入 Surprise Me 视图后由父组件隐藏
 * - 尊重 prefers-reduced-motion
 */
import { useEffect, useState } from 'react'
import { Sparkle, Close } from './icons.jsx'

/* 模块级：跨前端视图切换保留，刷新页面自然重置 */
let dismissedThisSession = false

export function surpriseEntryDismissed() {
  return dismissedThisSession
}

export default function SurpriseMeButton({ hidden = false, onEnter }) {
  const [dismissed, setDismissed] = useState(dismissedThisSession)
  const [reduceMotion, setReduceMotion] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const sync = () => setReduceMotion(Boolean(mq?.matches))
    sync()
    mq?.addEventListener?.('change', sync)
    return () => mq?.removeEventListener?.('change', sync)
  }, [])

  if (hidden || dismissed) return null

  return (
    <div className="fixed bottom-20 right-4 z-40 sm:bottom-28 sm:right-6">
      <div className="relative">
        {/* 粒子：只在首次出现时播一次 */}
        {!reduceMotion && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-0">
            {[
              'left-1 top-0',
              'right-0 top-1',
              'left-3 -bottom-1',
              'right-2 -top-1',
              'left-5 bottom-0',
            ].map((position, index) => (
              <span
                key={position}
                className={`ds-spark absolute h-1.5 w-1.5 rounded-full ${position}`}
                style={{ animationDelay: `${index * 120}ms` }}
              />
            ))}
          </span>
        )}

        <button
          type="button"
          onClick={onEnter}
          aria-label="Surprise Me"
          className={`relative inline-flex items-center gap-2 rounded-full bg-charcoal px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white shadow-lg shadow-charcoal/20 transition hover:bg-charcoal/90 active:scale-95 ${
            reduceMotion ? '' : 'ds-sm-bounce'
          }`}
        >
          <Sparkle className="h-3.5 w-3.5" />
          Surprise Me
        </button>

        <button
          type="button"
          onClick={() => {
            dismissedThisSession = true
            setDismissed(true)
          }}
          aria-label="Dismiss Surprise Me"
          className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-charcoal/50 ring-1 ring-charcoal/15 transition hover:text-charcoal"
        >
          <Close className="h-2.5 w-2.5" />
        </button>
      </div>
    </div>
  )
}
