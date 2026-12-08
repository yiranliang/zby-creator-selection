import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useBrands } from '../../hooks/useBrands.js'
import { loadBrandStats } from '../../store/productStore.js'
import BrandLogo from '../../components/admin/BrandLogo.jsx'
import { usePresencePeers } from '../../utils/presence.js'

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
 *
 * 卡片结构：左上角缩写 → logo 居中占满 → 底部一行「更新时间 + 商品数」。
 */
export default function BrandHub() {
  const { brands, status } = useBrands()
  const presencePeers = usePresencePeers()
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
            <div key={brand.id} style={{ animationDelay: `${index * 40}ms` }} className="fade-up">
            <Link
              to={`/admin/brands/${brand.id}/products`}
              className="group relative flex h-full min-h-[188px] flex-col justify-between overflow-hidden rounded-3xl border border-white/70 bg-white/45 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_10px_30px_-12px_rgba(35,32,28,0.18)] backdrop-blur-xl transition duration-200 ease-out hover:z-20 hover:scale-[1.06] hover:bg-white/70 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_26px_60px_-16px_rgba(35,32,28,0.32)]"
            >
              {/* 左上角：品牌缩写 */}
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-charcoal/40">
                {brand.id}
              </span>
                {(() => {
                  const editing = [
                    ...new Set(
                      presencePeers
                        .filter((peer) => peer.brand === brand.id)
                        .map((peer) => peer.name),
                    ),
                  ]
                  if (!editing.length) return null
                  return (
                    <span className="absolute right-4 top-4 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                      {editing.length} 人在线
                    </span>
                  )
                })()}

              {/* Logo：白底方块，居中占满整行 */}
              <div className="mt-3 flex h-[76px] w-full items-center justify-center px-2 py-2">
                <BrandLogo brand={brand} className="max-h-full w-auto max-w-full object-contain" />
              </div>

              {/* 底部一行：更新时间 + 前台在展 / 总件数 */}
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-[12.5px] leading-relaxed text-charcoal/55">
                  {relativeTime(stat.updatedAt)}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[12px] tabular-nums text-charcoal/45">
                    前台 {stat.visibleCount ?? 0}
                  </span>
                  <span className="ds-btn ds-btn-primary h-7 px-2.5 text-[12px] tabular-nums">
                    {stat.count} 件
                  </span>
                </span>
              </div>
            </Link>
            </div>
          )
        })}

        {/* 全部品牌：整行铺开，用页面同色系（卡其）而不是黑块 */}
        <div className="fade-up col-span-1 sm:col-span-2 lg:col-span-3">
        <Link
          to="/admin/products"
          className="group col-span-1 flex min-h-[132px] flex-col justify-between gap-4 rounded-3xl border border-white/70 bg-[#ece2d3]/85 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_10px_30px_-12px_rgba(35,32,28,0.18)] backdrop-blur-xl transition duration-200 ease-out hover:-translate-y-1 hover:bg-[#e8ddcb]/90 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_16px_40px_-14px_rgba(35,32,28,0.24)] sm:col-span-2 sm:flex-row sm:items-center sm:justify-between lg:col-span-3"
        >
          <div className="min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-charcoal/40">ALL</span>
            <div className="mt-2 text-[22px] font-semibold leading-tight tracking-tight text-charcoal">
              全部品牌
            </div>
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
      </div>

      {!brands.length && status !== 'missing' && (
        <p className="mt-6 text-[12px] text-charcoal-light">正在读取品牌…</p>
      )}
    </div>
  )
}
