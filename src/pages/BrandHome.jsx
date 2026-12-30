import { useEffect, useState } from 'react'
import { useBrands } from '../hooks/useBrands.js'
import { useSelection } from '../hooks/useSelection.js'
import { loadProductRows } from '../store/productStore.js'
import CodeModal from '../components/CodeModal.jsx'
import { generateCodeFromLines, saveRecord } from '../utils/code.js'
import { selectionItemsFromCart, submitCurrentSelection } from '../utils/selectionApi.js'
import { getInfluencerRef } from '../utils/storage.js'
import { isTeaser } from '../utils/teaser.js'
import { isComplete } from '../utils/lines.js'
import { loadBrands } from '../store/brandStore.js'
import { withBrandParam } from '../utils/brand.js'
import { editorialFor } from '../data/brandEditorial.js'
import StaffAccess from '../components/StaffAccess.jsx'

/**
 * Brand Home（无品牌参数时的入口页）
 * ────────────────────────────────
 * Typography-led Hero（无图片）+ 三列品牌卡片。
 * 数据：品牌清单 useBrands()；文案 src/data/brandEditorial.js（按 id 取，可缺省）。
 * 不挂载商品列表，也不触发目录查询。
 */
export default function BrandHome({ paidOnly = false }) {
  const { brands, status } = useBrands()
  const [retrying, setRetrying] = useState(false)
  const { lines: cartLines, totalUnits, increment, decrement, remove, clearAll } = useSelection(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [cartProducts, setCartProducts] = useState({})
  const [removed, setRemoved] = useState(0)
  const [codeModal, setCodeModal] = useState(null)

  const handleGenerate = () => {
    const payloadLines = cartLines
      .filter((line) => {
        const product = cartProducts[String(line.productId)]
        return product && !isTeaser(product) && isComplete(product, line.specs)
      })
      .map((line) => ({ productId: line.productId, qty: line.qty, specs: line.specs }))

    if (!payloadLines.length) return
    const { code, payload } = generateCodeFromLines(getInfluencerRef(), payloadLines)
    saveRecord({ code, ref: getInfluencerRef(), styles: cartLines.length, units: totalUnits, ts: payload.ts })
    setCartOpen(false)
    setCodeModal({ code, styles: cartLines.length, units: totalUnits })
  }

  /* 打开购物车时校验：商品已被删除的行自动移除并提示。 */
  useEffect(() => {
    if (!cartOpen || !cartLines.length) return
    let alive = true
    const ids = [...new Set(cartLines.map((line) => String(line.productId)))]
    loadProductRows(ids)
      .then((rows) => {
        if (!alive) return
        const map = {}
        for (const product of rows) map[String(product.id)] = product
        setCartProducts(map)
        const gone = cartLines.filter((line) => !map[String(line.productId)])
        if (gone.length) {
          for (const line of gone) remove(line.key)
          setRemoved(gone.length)
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [cartOpen, cartLines, remove])

  useEffect(() => {
    if (brands.length || status === 'ready') return
    loadBrands({ silent: true }).catch(() => {})
  }, [brands.length, status])

  const loading = !brands.length && status !== 'ready' && status !== 'missing'
  const failed = !brands.length && status === 'missing'

  const retry = async () => {
    setRetrying(true)
    try {
      await loadBrands()
    } finally {
      setRetrying(false)
    }
  }

  const total = String(brands.length).padStart(2, '0')

  const scrollToBrands = () => {
    document.getElementById('explore-brands')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="min-h-screen bg-cream">
      <main className="mx-auto w-full max-w-[1440px] px-5 sm:px-8">
        {/* ── Hero：纯排版 + 超大数字 ── */}
        <section className="ds-hero relative border-b border-charcoal/[0.08] pb-5 pt-7 sm:pb-6 sm:pt-8">
          <div className="leading-tight">
            <div className="text-[20px] font-semibold tracking-[0.03em] text-charcoal sm:text-[22px]">
              ZBY Group
            </div>
            <div className="mt-1 text-[11px] font-medium uppercase tracking-[0.16em] text-charcoal-light/70">
              Creator Selection
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-4 sm:mt-7">
            <div className="max-w-[720px]">
              <h1 className="text-[38px] font-semibold leading-[1.02] tracking-tight text-charcoal sm:text-[52px] lg:text-[62px]">
                A WORLD OF STYLE.
              </h1>
              <p className="mt-4 text-[15px] leading-relaxed text-charcoal-light sm:text-[16px]">
                Discover the brands behind your next great outfit.
              </p>
            </div>

          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 sm:mt-7">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-charcoal/45">
              {total} Brands · One Creator Destination
            </p>
            <button
              type="button"
              onClick={scrollToBrands}
              className="text-[11px] font-medium uppercase tracking-[0.18em] text-charcoal/50 transition hover:text-charcoal"
            >
              Scroll to Explore ↓
            </button>
          </div>
        </section>

        {/* ── Brand grid ── */}
        <section id="explore-brands" className="scroll-mt-6 pb-10 pt-6 sm:pb-14 sm:pt-8">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.18em] text-charcoal/70">
              Explore Our Brands
            </h2>
            <span className="text-[11px] tabular-nums tracking-[0.16em] text-charcoal/35">
              01 — {total}
            </span>
          </div>

          {loading && (
            <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={index}
                  className="overflow-hidden rounded-[8px] border border-charcoal/10 bg-white"
                >
                  <div className="aspect-[3/4] w-full animate-pulse bg-cream-dark" />
                  <div className="space-y-2 p-4">
                    <div className="h-4 w-1/2 animate-pulse rounded bg-cream-dark" />
                    <div className="h-3 w-1/3 animate-pulse rounded bg-cream-dark" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {failed && (
            <div className="mt-5 rounded-[8px] border border-charcoal/10 bg-white p-6 text-center">
              <p className="text-[14px] text-charcoal">Brand list is unavailable right now.</p>
              <button
                type="button"
                onClick={retry}
                disabled={retrying}
                className="ds-btn ds-btn-secondary mt-3"
              >
                {retrying ? 'Retrying…' : 'Try again'}
              </button>
            </div>
          )}

          {!loading && !failed && brands.length === 0 && (
            <div className="mt-5 rounded-[8px] border border-charcoal/10 bg-white p-6 text-center">
              <p className="text-[14px] text-charcoal">No brands are available yet.</p>
            </div>
          )}

          {brands.length > 0 && (
            <ul className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {brands.map((brand, index) => {
                const editorial = editorialFor(brand.id)
                const base = withBrandParam(
                  typeof window === 'undefined' ? '/' : window.location.href,
                  [brand.id],
                )
                /* from=all 必须写进 search，不能拼在 hash 后面：
                 * 否则生成 ?brand=fs#/&from=all，路由匹配不到，整页空白。 */
                const url = new URL(base)
                url.searchParams.set('from', 'all')
  if (paidOnly) url.searchParams.set('paid', '1')
                const href = url.toString()

                return (
                  <li
                    key={brand.id}
                    className="ds-brand-card"
                    style={{ animationDelay: `${index * 80}ms` }}
                  >
                    <a
                      href={href}
                      className="group flex h-full flex-col overflow-hidden rounded-[8px] border border-charcoal/10 bg-white transition-transform duration-300 hover:-translate-y-[3px]"
                    >
                      <span className="block aspect-[3/4] w-full overflow-hidden bg-cream-dark">
                        {editorial.cover ? (
                          <img
                            src={editorial.cover}
                            alt={`${brand.name} campaign`}
                            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                          />
                        ) : (
                          <span className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#F0EDE7]">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-charcoal/35">
                              {brand.name}
                            </span>
                            <span className="text-[9px] uppercase tracking-[0.18em] text-charcoal/25">
                              Visual coming soon
                            </span>
                          </span>
                        )}
                      </span>

                      <span className="flex flex-1 flex-col gap-2 p-4 text-left">
                        <span className="text-[17px] font-semibold tracking-tight text-charcoal sm:text-[18px]">
                          {brand.name}
                        </span>
                        {editorial.category && (
                          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
                            {editorial.category}
                          </span>
                        )}
                        {editorial.statement && (
                          <span className="text-[14px] font-medium leading-snug text-charcoal/85">
                            {editorial.statement}
                          </span>
                        )}
                        {editorial.description && (
                          <span className="line-clamp-2 text-[12px] leading-relaxed text-charcoal-light">
                            {editorial.description}
                          </span>
                        )}
                        <span className="mt-auto pt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-charcoal/40 transition group-hover:text-accent">
                          Explore Brand →
                        </span>
                      </span>
                    </a>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </main>

      <footer className="border-t border-charcoal/[0.07] px-5 py-6 text-center sm:px-8">
        <p className="text-[11px] text-charcoal-light/60">
          For ZBY internal creators only. Please do not share without permission.
        </p>
        <div className="mt-3">
          <StaffAccess />
        </div>
      </footer>
      {totalUnits > 0 && (
        <button
          type="button"
          onClick={() => { setCartOpen(true); setRemoved(0) }}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-charcoal px-4 py-3 text-[12px] font-medium text-cream shadow-xl"
          aria-label="Open selection"
        >
          Your selection
          <span className="rounded-full bg-cream/20 px-2 py-0.5 tabular-nums">{totalUnits}</span>
        </button>
      )}

      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-charcoal/30 backdrop-blur-sm" onClick={() => setCartOpen(false)}>
          <aside className="flex h-full w-full max-w-md flex-col bg-cream p-5" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-charcoal">Your selection</h2>
              <button type="button" onClick={() => setCartOpen(false)} className="text-[12px] text-charcoal/60">Close</button>
            </div>
            {removed > 0 && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900">
                {removed} item(s) are no longer available and were removed.
              </p>
            )}
            <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
              {cartLines.map((line) => {
                const product = cartProducts[String(line.productId)]
                return (
                  <div key={line.key} className="flex items-center gap-3 rounded-xl bg-white p-3">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-cream-dark">
                      {product?.image && <img src={product.image} alt="" className="h-full w-full object-contain" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-charcoal">{product?.name || line.productId}</p>
                      <p className="text-[11px] text-charcoal/55">
                        {Object.values(line.specs || {}).filter(Boolean).join(" / ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => decrement(line.key)} className="h-6 w-6 rounded-full bg-cream-dark text-[12px]">−</button>
                      <span className="w-5 text-center text-[12px] tabular-nums">{line.qty}</span>
                      <button type="button" onClick={() => increment(line.key)} className="h-6 w-6 rounded-full bg-cream-dark text-[12px]">+</button>
                    </div>
                    <button type="button" onClick={() => remove(line.key)} className="text-[11px] text-red-500">Remove</button>
                  </div>
                )
              })}
            </div>
            <div className="mt-3 flex items-center justify-between">
              <button type="button" onClick={() => { clearAll(); setRemoved(0) }} className="text-[11.5px] text-charcoal/60">Clear all</button>
              <span className="text-[12px] font-medium text-charcoal">{totalUnits} items</span>

              <button
                type="button"
                onClick={handleGenerate}
                className="mt-2 w-full rounded-full bg-accent py-3 text-[13px] font-medium text-white"
              >
                Generate my code
              </button>
            </div>
          </aside>
        </div>
      )}

    {codeModal && (
      <CodeModal
        open
        code={codeModal.code}
        totalStyles={codeModal.styles}
        totalUnits={codeModal.units}
        onClose={() => setCodeModal(null)}
      />
    )}

    </div>
  )
}
