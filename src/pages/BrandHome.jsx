import { useEffect, useState } from 'react'
import { useBrands } from '../hooks/useBrands.js'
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
export default function BrandHome() {
  const { brands, status } = useBrands()
  const [retrying, setRetrying] = useState(false)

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
        <section className="ds-hero relative border-b border-charcoal/[0.08] pb-6 pt-8 sm:pb-8 sm:pt-10">
          <div className="leading-tight">
            <div className="text-[20px] font-semibold tracking-[0.03em] text-charcoal sm:text-[22px]">
              ZBY Group
            </div>
            <div className="mt-1 text-[11px] font-medium uppercase tracking-[0.16em] text-charcoal-light/70">
              Creator Selection
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-4 sm:mt-10 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[720px]">
              <h1 className="text-[38px] font-semibold leading-[1.02] tracking-tight text-charcoal sm:text-[52px] lg:text-[62px]">
                A WORLD OF STYLE.
              </h1>
              <p className="mt-4 text-[15px] leading-relaxed text-charcoal-light sm:text-[16px]">
                Discover the brands behind your next great outfit.
              </p>
            </div>

            {/* 超大数字：低对比度辅助视觉，品牌数量动态 */}
            <div
              aria-hidden="true"
              className="pointer-events-none select-none text-[110px] font-light leading-none tracking-tight text-[#E8E1D8] sm:text-[150px] lg:text-[200px]"
            >
              {total}
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 sm:mt-10">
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
                const href = `${base}${base.includes('?') ? '&' : '?'}from=all`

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
    </div>
  )
}
