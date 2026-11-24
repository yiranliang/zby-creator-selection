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
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-charcoal-light">
          先选一件事：解码查单，还是进入某个品牌管理商品与档期。
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Link
          to="/admin/lookup"
          className="group rounded-3xl bg-white p-7 ring-1 ring-charcoal/[0.07] transition hover:-translate-y-0.5 hover:ring-charcoal/25"
        >
          <div className="text-[11px] font-medium uppercase tracking-[0.16em] text-charcoal-light/70">
            01
          </div>
          <div className="mt-2 text-[19px] font-semibold text-charcoal">查询选品码</div>
          <p className="mt-2 text-[12px] leading-relaxed text-charcoal-light">
            粘贴红人发来的码，解出商品、颜色尺码与 ASIN。任何品牌都能查，不需要先选品牌。
          </p>
          <span className="mt-5 inline-flex items-center gap-1 text-[12px] font-medium text-accent">
            去查询 →
          </span>
        </Link>

        <Link
          to="/admin/brands"
          className="group rounded-3xl bg-white p-7 ring-1 ring-charcoal/[0.07] transition hover:-translate-y-0.5 hover:ring-charcoal/25"
        >
          <div className="text-[11px] font-medium uppercase tracking-[0.16em] text-charcoal-light/70">
            02
          </div>
          <div className="mt-2 text-[19px] font-semibold text-charcoal">品牌大厅</div>
          <p className="mt-2 text-[12px] leading-relaxed text-charcoal-light">
            选择品牌后进入它的商品库与秒杀档期。新增、导入都会自动锁定在该品牌。
          </p>
          <span className="mt-5 inline-flex items-center gap-1 text-[12px] font-medium text-accent">
            选择品牌 →
          </span>
        </Link>
      </div>
    </div>
  )
}
