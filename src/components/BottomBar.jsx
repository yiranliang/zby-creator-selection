import { memo, useState } from 'react'
import { Sparkle, ChevronUp, ChevronDown, Bag } from './icons.jsx'

/**
 * Sticky bottom bar
 * ──────────────────
 * Left: tap the count to open the selection preview.
 * Right: generate the code.
 *
 * THREE NUMBERS, NOT ONE
 * A creator can take the same piece in two colours, so "how many did she pick"
 * has three honest answers:
 *   styles    distinct products   — what ops thinks of as the order
 *   variants  combinations        — what actually has to be pulled
 *   units     sum of quantities   — what goes in the box
 * The big badge is styles; variants and units appear next to it only when they
 * differ, so a simple one-of-each selection still reads "1 style · 1 item".
 */
function BottomBar({ styles, variants, units, onOpenCart, onGenerate }) {
  /* 折叠：只留一枚圆形按钮 + 角标气泡，展开还是原来的长条 */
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

  if (collapsed) {
    return (
      <div className="fixed bottom-4 right-4 z-40 sm:bottom-6 sm:right-6">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label={`Open selection (${units})`}
          className="relative flex h-12 w-12 items-center justify-center rounded-full border border-charcoal/20 bg-white text-charcoal shadow-lg shadow-charcoal/10 transition active:scale-95"
        >
          <Bag className="h-5 w-5" />
          {!empty && (
            <span
              key={`collapsed-${units}`}
              className="ds-badge-pop absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold tabular-nums text-white ring-2 ring-white"
            >
              {units}
            </span>
          )}
        </button>
      </div>
    )
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2 sm:bottom-6 sm:right-6">

      <div className="flex items-stretch overflow-hidden rounded-full border border-charcoal/20 bg-white shadow-lg shadow-charcoal/10">
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse selection"
          className="flex shrink-0 items-center justify-center self-stretch rounded-l-full px-3 text-charcoal/55 transition hover:bg-cream-dark hover:text-charcoal"
        >
          {/* 指向右下角（收起后的位置） */}
          <ChevronDown className="h-4 w-4 -rotate-90" />
        </button>
        <span aria-hidden="true" className="h-6 w-px shrink-0 bg-charcoal/10" />
        <div className="flex w-full items-center justify-between gap-3 gap-2 px-2 py-1.5 sm:px-3">
          {/* Count → opens the cart */}
          <button
            type="button"
            onClick={onOpenCart}
            className="group flex min-w-0 items-center gap-2.5 rounded-xl py-1 pr-2 text-left transition hover:bg-cream-dark/60 active:scale-[0.98]"
            aria-label="View your selection"
          >
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cream-dark text-charcoal">
              <span key={`count-${styles}`} className="ds-badge-pop text-[13px] font-semibold tabular-nums">{styles}</span>
              {units > styles && (
                <span key={`badge-${units}`} className="ds-badge-pop absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[9px] font-semibold text-white">
                  {units}
                </span>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="text-[12.5px] font-medium text-charcoal">
                  {empty ? 'Empty' : 'Your selection'}
                </span>
                {!empty && <ChevronUp className="h-3 w-3 text-charcoal-light" />}
              </div>
              <div className="mt-0.5 hidden truncate text-[11px] text-charcoal-light sm:block">
                {detail}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onGenerate}
            disabled={empty}
            className={`flex shrink-0 items-center gap-2 rounded-full px-5 py-3 text-[13px] font-medium transition-all duration-200 sm:px-6 sm:text-sm ${
              empty
                ? 'cursor-not-allowed bg-charcoal/10 text-charcoal/35'
                : 'bg-accent text-white shadow-lg shadow-accent/25 hover:bg-accent-dark active:scale-95'
            }`}
          >
            <Sparkle className="h-4 w-4" />
            Generate my code
          </button>
        </div>
      </div>
    </div>
  )
}

/* Memoised: it reads three numbers and three callbacks, all stable. */
export default memo(BottomBar)
