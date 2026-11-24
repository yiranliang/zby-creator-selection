import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useBrands } from '../../hooks/useBrands.js'
import { loadBrandStats } from '../../store/productStore.js'

/** 「3 天前 / 2 小时前」——大厅卡片右下角那行，比时间戳好读。 */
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
  const months = Math.floor(days / 30)
  return `${months} 个月前更新`
}

/**
 * 品牌选择大厅
 * ─────────────
 *
 * 登录后台先落在这里：BD 的任务总是"某个品牌的商品"，而不是"整个集团"。
 * 选品牌 → 进该品牌控制台，品牌写进 URL（`/admin/brands/:id/products`），
 * 刷新/分享链接/后退都保持上下文。
 *
 * 大厅只读两样东西：`brands` 字典 + 每个品牌的「商品数 / 最近更新时间」。
 * **不加载商品目录** —— 1200 件商品时，打开后台的第一屏不该付出拉目录的代价。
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
              className="fade-up group relative flex min-h-[168px] flex-col justify-between overflow-hidden rounded-3xl bg-white p-5 ring-1 ring-charcoal/[0.07] transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-charcoal/5 hover:ring-charcoal/20"
            >
              {/* 顶部：品牌 id（小） + 商品数（右） */}
              <div className="flex items-start justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-charcoal-light/60">
                  {brand.id}
                </span>
                <span className="rounded-full bg-cream-dark px-2 py-0.5 text-[12.5px] tabular-nums text-charcoal/65">
                  {stat.count} 件商品
                </span>
              </div>

              {/* 中部：大字品牌名 */}
              <div className="mt-4">
                {brand.logoUrl && (
                  <img
                    src={brand.logoUrl}
                    alt={brand.name}
                    className="mb-2 h-8 w-auto max-w-[130px] object-contain"
                  />
                )}
                <div className="truncate text-[20px] font-semibold leading-tight tracking-tight text-charcoal">
                  {brand.name}
                </div>
              </div>

              {/* 底部：最近更新 + 进入箭头 */}
              <div className="mt-4 flex items-center justify-between">
                <span className="text-[13px] text-charcoal-light">
                  {relativeTime(stat.updatedAt)}
                </span>
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-cream-dark text-[13px] text-charcoal/70 transition group-hover:translate-x-0.5 group-hover:bg-charcoal group-hover:text-white"
                >
                  →
                </span>
              </div>
            </Link>
          )
        })}

        {/* 全部品牌：进跨品牌总览（数量大、适合核对与导出） */}
        <Link
          to="/admin/products"
          className="group relative flex min-h-[168px] flex-col justify-between overflow-hidden rounded-3xl bg-charcoal p-5 text-white transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-charcoal/20"
        >
          <div className="flex items-start justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/50">ALL</span>
          </div>
          <div className="mt-4">
            <div className="text-[20px] font-semibold leading-tight tracking-tight">全部品牌</div>
            <p className="mt-1 text-[12px] leading-relaxed text-white/70">
              跨品牌总览：核对、导出、改品牌。
            </p>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <span className="text-[13px] text-white/75">全部商品与档期</span>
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
