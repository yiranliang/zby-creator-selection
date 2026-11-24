import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useBrands } from '../../hooks/useBrands.js'
import { loadBrandStats } from '../../store/productStore.js'

/** 「3 天前 / 2 小时前」 */
function relativeTime(ms) {
  if (!ms) return '还没有商品'
  const diff = Date.now() - ms
  if (diff < 60_000) return '刚刚更新'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `${minutes} 分钟前更新`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前更新`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前更新`
  return `${Math.floor(days / 30)} 个月前更新`
}

/* 每张卡一层浅渐变：只为了让九宫格有区分度，不承载信息。 */
const TINTS = [
  'linear-gradient(150deg,#eaf7f0 0%,#e7f1fb 100%)',
  'linear-gradient(150deg,#e8f1fb 0%,#e9e8fb 100%)',
  'linear-gradient(150deg,#f1eefb 0%,#f6eaf6 100%)',
  'linear-gradient(150deg,#f7eef8 0%,#f3e9f1 100%)',
  'linear-gradient(150deg,#eaf5f8 0%,#e6f2ee 100%)',
  'linear-gradient(150deg,#fdf2e9 0%,#fbe9e6 100%)',
  'linear-gradient(150deg,#fdeeea 0%,#f6e9f3 100%)',
  'linear-gradient(150deg,#eaf6f1 0%,#e9f3f8 100%)',
  'linear-gradient(150deg,#eef4fb 0%,#f1eefb 100%)',
]

/**
 * 品牌选择大厅
 * ─────────────
 * 选品牌 → 进该品牌控制台（品牌写进 URL）。大厅只读 brands 字典 + 每个品牌的
 * 「商品数 / 最近更新时间」，不加载商品目录。
 */
export default function BrandHub() {
  const { brands, status } = useBrands()
  const [stats, setStats] = useState({})

  useEffect(() => {
    let alive = true
    loadBrandStats()
      .then((next) => {
        if (alive) setStats(next)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  return (
    <div className="mx-auto w-full max-w-6xl">
      <header className="mb-7">
        <h1 className="text-[24px] font-semibold tracking-tight text-charcoal">品牌大厅</h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-charcoal-light">
          选择品牌后进入它的商品库与秒杀档期。新增、导入都会自动锁定在该品牌。
        </p>
      </header>

      {status === 'missing' && (
        <div className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-[12px] leading-relaxed text-amber-900/85 ring-1 ring-amber-200/60">
          读不到 brands 表 —— 先在 Supabase 跑一次 supabase/24-brands.sql。
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {brands.map((brand, index) => {
          const stat = stats[brand.id] || { count: 0, updatedAt: 0 }
          return (
            <Link
              key={brand.id}
              to={`/admin/brands/${brand.id}/products`}
              style={{
                animationDelay: `${index * 40}ms`,
                backgroundImage: TINTS[index % TINTS.length],
              }}
              className="fade-up group relative flex min-h-[196px] flex-col justify-between overflow-hidden rounded-3xl p-5 ring-1 ring-charcoal/[0.05] transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-charcoal/5 hover:ring-charcoal/15"
            >
              {/* 右上角：装饰性书签（和参考稿一致，不承载交互） */}
              <span
                aria-hidden="true"
                className="absolute right-4 top-4 text-charcoal/15 transition group-hover:text-charcoal/30"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1Z" />
                </svg>
              </span>

              {/* 顶部：品牌 Logo（白底小方块） */}
              <div className="flex items-start gap-2">
                <span className="flex h-11 w-[86px] items-center justify-center rounded-xl bg-white/85 px-2 py-1.5 ring-1 ring-charcoal/[0.04]">
                  {brand.logoUrl ? (
                    <img
                      src={brand.logoUrl}
                      alt={brand.name}
                      className="max-h-full w-auto max-w-full object-contain"
                    />
                  ) : (
                    <span className="font-serif text-[15px] font-semibold text-charcoal">
                      {(brand.name || brand.id).charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
              </div>

              {/* 中部：品牌名 + 最近更新 */}
              <div className="mt-4">
                <div className="truncate text-[20px] font-semibold leading-tight tracking-tight text-charcoal">
                  {brand.name}
                </div>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-charcoal/55">
                  {relativeTime(stat.updatedAt)}
                </p>
              </div>

              {/* 底部：右侧商品数胶囊 */}
              <div className="mt-4 flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-charcoal/35">
                  {brand.id}
                </span>
                <span className="rounded-full bg-charcoal/85 px-2.5 py-1 text-[11.5px] font-medium tabular-nums text-white">
                  {stat.count} 件
                </span>
              </div>
            </Link>
          )
        })}

        {/* 全部品牌：跨品牌总览 */}
        <Link
          to="/admin/products"
          className="fade-up group relative flex min-h-[196px] flex-col justify-between overflow-hidden rounded-3xl bg-charcoal p-5 text-white transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-charcoal/20"
        >
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">ALL</span>
          <div className="mt-4">
            <div className="text-[20px] font-semibold leading-tight tracking-tight">全部品牌</div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-white/65">
              跨品牌总览：核对、导出、改品牌。
            </p>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <span className="text-[12.5px] text-white/55">全部商品与档期</span>
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-[13px] transition group-hover:translate-x-0.5 group-hover:bg-white group-hover:text-charcoal"
            >
              →
            </span>
          </div>
        </Link>
      </div>

      {!brands.length && status !== 'missing' && (
        <p className="mt-6 text-[12px] text-charcoal-light">正在读取品牌…</p>
      )}
    </div>
  )
}
