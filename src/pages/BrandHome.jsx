import { useEffect, useState } from 'react'
import { useBrands } from '../hooks/useBrands.js'
import { loadBrands } from '../store/brandStore.js'
import { withBrandParam } from '../utils/brand.js'
import StaffAccess from '../components/StaffAccess.jsx'

/**
 * Brand Home（无品牌参数时的入口页）
 * ────────────────────────────────
 * 只做一件事：把「品牌」作为入口列出来，点了才进商品页。
 * 这里不挂载任何商品列表 / 筛选器，也不会触发目录查询。
 *
 * 数据全部来自 useBrands()（public.brands），排序沿用 sort_order；
 * 卡片里的链接用 withBrandParam 生成，和现有 ?brand= 规则完全一致。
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
          <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-40 animate-pulse rounded-[12px] border border-charcoal/10 bg-white/70"
              />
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
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
            {brands.map((brand) => {
              const href = withBrandParam(
                typeof window === 'undefined' ? '/' : window.location.href,
                [brand.id],
              )
              return (
                <li key={brand.id}>
                  <a
                    href={`${href}${href.includes('?') ? '&' : '?'}from=all`}
                    className="group flex h-full flex-col items-center justify-between gap-4 rounded-[12px] border border-charcoal/10 bg-white px-4 py-8 transition hover:border-charcoal/25 hover:shadow-sm"
                  >
                    <span className="flex h-14 w-full items-center justify-center">
                      <BrandLogo brand={brand} />
                    </span>
                    <span className="text-[12px] font-medium uppercase tracking-[0.14em] text-charcoal">
                      {brand.name}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-charcoal/40 transition group-hover:text-accent">
                      Explore Brand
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

/* Logo：加载失败回退品牌名（不拉伸、不裁切） */
function BrandLogo({ brand }) {
  const [failed, setFailed] = useState(false)
  const src = brand.logoUrl || `/brands/${brand.id}.png`

  if (failed || !src) {
    return (
      <span className="text-[13px] font-semibold uppercase tracking-[0.1em] text-charcoal/70">
        {brand.name}
      </span>
    )
  }

  return (
    <img
      src={src}
      alt={brand.name}
      onError={() => setFailed(true)}
      className="max-h-14 w-auto max-w-[160px] object-contain"
    />
  )
}
