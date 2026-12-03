import { useEffect, useState } from 'react'
import { useBrands } from '../hooks/useBrands.js'
import { loadBrands } from '../store/brandStore.js'
import { withBrandParam } from '../utils/brand.js'
import { editorialFor } from '../data/brandEditorial.js'
import StaffAccess from '../components/StaffAccess.jsx'

/**
 * Brand Home（无品牌参数时的入口页）
 * ────────────────────────────────
 * Editorial 布局：Hero（左文右图）+ 三列品牌卡片。
 * 数据：品牌清单 useBrands()；编辑文案 src/data/brandEditorial.js（按 id 取，可缺省）。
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

  return (
    <div className="min-h-screen bg-cream">
      <header className="border-b border-charcoal/[0.07] px-5 py-4 sm:px-8">
        <div className="mx-auto flex w-full max-w-[1440px] items-baseline justify-between">
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-[0.04em] text-charcoal sm:text-base">
              ZBY Group
            </div>
            <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-charcoal-light/70">
              Creator Selection
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] px-5 py-8 sm:px-8 sm:py-12">
        {/* ── Hero ── */}
        <section className="ds-hero grid items-center gap-8 lg:grid-cols-[45fr_55fr] lg:gap-12">
          <div className="max-w-xl">
            <h1 className="text-[34px] font-semibold leading-[1.05] tracking-tight text-charcoal sm:text-[40px] lg:text-[46px]">
              A WORLD OF STYLE.
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-charcoal-light sm:text-[16px]">
              Discover the brands behind your next great outfit.
            </p>
            <p className="mt-6 text-[11px] font-medium uppercase tracking-[0.2em] text-charcoal/45">
              {total || '09'} Brands · One Creator Destination
            </p>
          </div>

          <div className="relative">
            <div className="flex justify-center overflow-hidden rounded-[8px] bg-cream-dark">
              <img
                src="/brands/covers/hero.webp"
                alt="ZBY Group brand editorial"
                className="h-auto max-h-[300px] w-auto max-w-full object-contain sm:max-h-[380px] lg:max-h-[440px]"
              />
            </div>
          </div>
        </section>

        {/* ── Brand grid ── */}
        <section className="mt-12 sm:mt-16">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.18em] text-charcoal/70">
              Explore Our Brands
            </h2>
            <span className="text-[11px] tabular-nums tracking-[0.16em] text-charcoal/35">
              01 — {total || '09'}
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
                const href = `${withBrandParam(
                  typeof window === 'undefined' ? '/' : window.location.href,
                  [brand.id],
                )}${typeof window !== 'undefined' && window.location.href.includes('?') ? '&' : '?'}from=all`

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

      <footer className="mt-4 border-t border-charcoal/[0.07] px-5 py-6 text-center sm:px-8">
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
