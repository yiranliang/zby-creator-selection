import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useBrands } from '../../hooks/useBrands.js'
import { loadBrandStats } from '../../store/productStore.js'
import BrandLogo from '../../components/admin/BrandLogo.jsx'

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
              style={{ animationDelay: `${index * 40}ms` }}
              /* 液态玻璃：半透明白 + 背景模糊 + 内侧一圈高光，底色直接透出页面的米色 */
              className="fade-up group relative flex min-h-[196px] flex-col justify-between overflow-hidden rounded-3xl border border-white/70 bg-white/45 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_10px_30px_-12px_rgba(35,32,28,0.18)] backdrop-blur-xl transition hover:-translate-y-0.5 hover:bg-white/60 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_16px_40px_-14px_rgba(35,32,28,0.24)]"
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
                <span className="flex h-[84px] w-[176px] items-center justify-center rounded-2xl bg-white/90 px-4 py-3 ring-1 ring-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-sm">
                  <BrandLogo brand={brand} />
                </span>
              </div>

              {/* 中部：品牌名 + 最近更新 */}
              <div className="mt-4">
                <p className="text-[13px] leading-relaxed text-charcoal/60">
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

        {/* 全部品牌：整行铺开，用页面同色系（卡其）而不是黑块 */}
        <Link
          to="/admin/products"
          className="fade-up group col-span-1 flex min-h-[132px] flex-col justify-between gap-4 rounded-3xl border border-white/70 bg-[#ece2d3]/85 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_10px_30px_-12px_rgba(35,32,28,0.18)] backdrop-blur-xl transition hover:-translate-y-0.5 hover:bg-[#e8ddcb]/90 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_16px_40px_-14px_rgba(35,32,28,0.24)] sm:col-span-2 lg:col-span-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-charcoal/40">ALL</span>
            <div className="mt-2 text-[22px] font-semibold leading-tight tracking-tight text-charcoal">
              全部品牌
            </div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-charcoal/60">
              跨品牌总览：核对、导出、改品牌。所有商品的全局排序都在这里。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="text-[12.5px] text-charcoal/55">全部商品与档期</span>
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/70 text-[15px] text-charcoal/70 ring-1 ring-white/80 transition group-hover:translate-x-0.5 group-hover:bg-charcoal group-hover:text-white"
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
