import { memo, useState } from 'react'
import { Sparkle, ChevronUp, ChevronDown, Bag } from './icons.jsx'

/**
 * 右下角悬浮购物车
 * ─────────────────
 * 展开：完整长条（数量 + 明细 + Generate）
 * 折叠：紧凑条（购物袋 + 数量 + 标题 + Generate）
 *
 * Generate my code 在任何状态下都保持可见且最醒目 —— 它是选品流程的下一步。
 */
function BottomBar({ styles, variants, units, onOpenCart, onGenerate }) {
  const [collapsed, setCollapsed] = useState(false)
  const empty = variants === 0

  const detail = empty
    ? 'Nothing selected yet'
    : [
        `${styles} ${styles === 1 ? 'style' : 'styles'}`,
        variants > styles ? `${variants} variants` : null,
        `${units} ${units === 1 ? 'item' : 'items'}`,
      ]
        .filter(Boolean)
        .join(' · ')

  return (
    <div className="fixed bottom-4 right-4 z-40 sm:bottom-6 sm:right-6" data-cart-target>
      <div className="flex items-stretch overflow-hidden rounded-full border border-charcoal/15 bg-white shadow-lg shadow-charcoal/10 transition-all duration-300">
        <button
          type="button"
          onClick={() => setCollapsed((current) => !current)}
          aria-label={collapsed ? 'Expand selection' : 'Collapse selection'}
          aria-expanded={!collapsed}
          className="flex shrink-0 items-center justify-center self-stretch rounded-l-full px-3 text-charcoal/55 transition hover:bg-cream-dark hover:text-charcoal"
        >
          {collapsed ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4 -rotate-90" />
          )}
        </button>

        <span aria-hidden="true" className="my-2 w-px shrink-0 bg-charcoal/10" />

        <button
          type="button"
          onClick={onOpenCart}
          aria-label={`Open selection (${units})`}
          className="flex shrink-0 items-center px-3 py-2 transition hover:bg-cream-dark/60"
        >
          <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-cream-dark text-charcoal">
            <Bag className="h-4 w-4" />
            {!empty && (
              <span
                key={`badge-${units}`}
                className="ds-badge-pop absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold tabular-nums text-white ring-2 ring-white"
              >
                {units}
              </span>
            )}
          </span>
        </button>

        <button type="button" onClick={onOpenCart} className="min-w-0 pr-2 text-left transition">
          <span className="block text-[12.5px] font-medium text-charcoal">Your selection</span>
          {!collapsed && (
            <span className="mt-0.5 block max-w-[170px] truncate text-[11px] text-charcoal-light">
              {detail}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onGenerate}
          disabled={empty}
          className={`my-1.5 mr-1.5 inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap leading-none rounded-full text-[13px] font-semibold transition active:scale-[0.98] ${
            collapsed ? 'px-3 py-2' : 'px-4 py-2.5'
          } ${
            empty
              ? 'cursor-not-allowed bg-charcoal/10 text-charcoal/35'
              : 'bg-accent text-white shadow-sm shadow-accent/25 hover:bg-accent-dark'
          }`}
        >
          <Sparkle className="h-4 w-4 shrink-0" />
          {collapsed ? 'Generate' : 'Generate my code'}
        </button>
      </div>
    </div>
  )
}

export default memo(BottomBar)
