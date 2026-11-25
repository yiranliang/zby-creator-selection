import { Link } from 'react-router-dom'

/**
 * 后台首页
 * ─────────
 *
 * 登录后只有两个动作：**查码**（红人发来一个码）或**进品牌**（上新/排期）。
 * 之前这里直接进商品库，于是"我在哪个品牌"这件事从来没被问过 —— 现在它必须
 * 被问一次，因为品牌决定了后面所有页面的数据范围。
 */
export default function AdminHome() {
  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="mb-7">
        <h1 className="text-[24px] font-semibold tracking-tight text-charcoal">管理后台</h1>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Link
          to="/admin/lookup"
          className="group relative flex min-h-[200px] flex-col justify-between overflow-hidden rounded-3xl bg-white p-6 ring-1 ring-charcoal/[0.07] transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-charcoal/5 hover:ring-charcoal/20"
        >
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-charcoal-light/60">
            01 · Lookup
          </span>
          <div className="mt-6">
            <div className="text-[24px] font-semibold leading-tight tracking-tight text-charcoal">
              查询选品码
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between">
            <span className="text-[11px] text-charcoal-light/75">红人发来码时用这个</span>
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-cream-dark text-[13px] text-charcoal/70 transition group-hover:translate-x-0.5 group-hover:bg-charcoal group-hover:text-white"
            >
              →
            </span>
          </div>
        </Link>

        <Link
          to="/admin/brands"
          className="group relative flex min-h-[200px] flex-col justify-between overflow-hidden rounded-3xl bg-white p-6 ring-1 ring-charcoal/[0.07] transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-charcoal/5 hover:ring-charcoal/20"
        >
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-charcoal-light/60">
            02 · Brands
          </span>
          <div className="mt-6">
            <div className="text-[24px] font-semibold leading-tight tracking-tight text-charcoal">
              品牌大厅
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between">
            <span className="text-[11px] text-charcoal-light/75">上新 / 排期从这里进</span>
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-cream-dark text-[13px] text-charcoal/70 transition group-hover:translate-x-0.5 group-hover:bg-charcoal group-hover:text-white"
            >
              →
            </span>
          </div>
        </Link>
      </div>
    </div>
  )
}
