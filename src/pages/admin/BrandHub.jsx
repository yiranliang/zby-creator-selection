import { Link } from 'react-router-dom'
import { useBrands } from '../../hooks/useBrands.js'
import { useAdminRole } from '../../hooks/useAdminRole.js'

/**
 * 品牌选择大厅
 * ─────────────
 *
 * 登录后台先落在这里：BD 的任务总是"某个品牌的商品"，而不是"整个集团的商品"。
 * 选品牌 → 进该品牌控制台，品牌作为 URL 的一部分（`/admin/brands/:id/products`），
 * 所以刷新、分享链接、后退都保持上下文。
 *
 * 大厅本身**不加载商品**：只读 `brands` 字典。1200 件商品时，打开后台的
 * 第一屏也不该付出拉目录的代价。
 */
export default function BrandHub() {
  const { brands, status } = useBrands()
  const role = useAdminRole()

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="mb-6">
        <h1 className="text-[22px] font-semibold tracking-tight text-charcoal">选择品牌</h1>
        <p className="mt-1 text-[12px] leading-relaxed text-charcoal-light">
          进入某个品牌后，商品库、导入和秒杀档期都只会显示该品牌的商品。
          查单是全局功能，任何品牌的码都能直接查。
        </p>
      </header>

      {status === 'missing' && (
        <div className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-[12px] leading-relaxed text-amber-900/85 ring-1 ring-amber-200/60">
          读不到 brands 表 —— 先在 Supabase 跑一次 supabase/24-brands.sql。
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {brands.map((brand) => (
          <Link
            key={brand.id}
            to={`/admin/brands/${brand.id}/products`}
            className="group flex items-center justify-between rounded-2xl bg-white px-5 py-6 ring-1 ring-charcoal/[0.06] transition hover:-translate-y-0.5 hover:ring-charcoal/20"
          >
            <div className="min-w-0">
              {brand.logoUrl && (
                <img
                  src={brand.logoUrl}
                  alt={brand.name}
                  className="mb-2 h-8 w-auto max-w-[120px] object-contain"
                />
              )}
              <div className="truncate text-[16px] font-medium text-charcoal">{brand.name}</div>
              <div className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-charcoal-light/70">
                {brand.id}
              </div>
            </div>
            <span
              aria-hidden="true"
              className="text-[18px] text-charcoal-light/40 transition group-hover:translate-x-0.5 group-hover:text-charcoal"
            >
              →
            </span>
          </Link>
        ))}
      </div>

      {!brands.length && status !== 'missing' && (
        <p className="mt-6 text-[12px] text-charcoal-light">正在读取品牌…</p>
      )}

      {role === 'owner' && (
        <Link
          to="/admin/products"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-charcoal px-4 py-2 text-[12px] font-medium text-white transition hover:bg-charcoal/85"
        >
          全部品牌总览 →
        </Link>
      )}

      <p className="mt-8 text-[11.5px] leading-relaxed text-charcoal-light">
        需要看全部品牌？用顶部「全部商品」—— 那是跨品牌总览，适合核对与导出，
        日常上新请在品牌内完成，避免把商品建到别的品牌。
      </p>
    </div>
  )
}
