import { useEffect, useState } from 'react'
import { useBrands } from '../hooks/useBrands.js'
import { loadBrands } from '../store/brandStore.js'
import { withBrandParam } from '../utils/brand.js'
import { editorialFor } from '../data/brandEditorial.js'
import StaffAccess from '../components/StaffAccess.jsx'

/**
 * Brand Home（无品牌参数时的入口页）
 * ────────────────────────────────
 * Editorial 风格：每张卡「上方品牌形象图 + 下方文字信息」。
 * 数据来源：品牌清单 useBrands()，文案 src/data/brandEditorial.js（按 id 取，可缺省）。
 * 不挂载商品列表、不触发目录查询。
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

  return (
    <div className="min-h-screen bg-cream">
      <header className="border-b border-charcoal/[0.07] px-5 py-4 sm:px-8">
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-[0.04em] text-charcoal sm:text-base">
            ZBY Group
          </div>
          <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-charcoal-light/70">
            Creator Selection
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="text-[26px] font-semibold tracking-tight text-charcoal">Discover Our Brands</h1>
        <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-charcoal-light">
          Explore our brands and discover styles for your next collaboration.
        </p>

        <h2 className="mt-10 text-[11px] font-semibold uppercase tracking-[0.18em] text-charcoal/45">
          Our Brands
        </h2>

        {loading && (
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="overflow-hidden rounded-[12px] border border-charcoal/10 bg-white"
              >
                <div className="aspect-[16/10] w-full animate-pulse bg-cream-dark" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-1/2 animate-pulse rounded bg-cream-dark" />
                  <div className="h-3 w-1/3 animate-pulse rounded bg-cream-dark" />
                </div>
              </div>
            ))}
          </div>
        )}

        {failed && (
          <div className="mt-4 rounded-[12px] border border-charcoal/10 bg-white p-6 text-center">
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
          <div className="mt-4 rounded-[12px] border border-charcoal/10 bg-white p-6 text-center">
            <p className="text-[14px] text-charcoal">No brands are available yet.</p>
          </div>
        )}

        {brands.length > 0 && (
          <ul className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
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
                    className="group flex h-full flex-col overflow-hidden rounded-[12px] border border-charcoal/10 bg-white transition-transform duration-300 hover:-translate-y-[3px]"
                  >
                    {/* 品牌形象图：4:3，cover；没有封面时用中性占位 */}
                    <span className="block aspect-[16/10] w-full overflow-hidden bg-cream-dark">
                      {editorial.cover ? (
                        <img
                          src={editorial.cover}
                          alt={`${brand.name} campaign`}
                          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-[10px] font-medium uppercase tracking-[0.18em] text-charcoal/30">
                          Brand image coming soon
                        </span>
                      )}
                    </span>

                    <span className="flex flex-1 flex-col gap-2 p-4 text-left">
                      <span className="text-[15px] font-semibold tracking-tight text-charcoal">
                        {brand.name}
                      </span>
                      {editorial.category && (
                        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
                          {editorial.category}
                        </span>
                      )}
                      {editorial.statement && (
                        <span className="text-[13px] font-medium leading-snug text-charcoal/85">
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
