import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatch } from 'react-router-dom'
import Toast from '../../components/Toast.jsx'
import ErrorBoundary from '../../components/ErrorBoundary.jsx'
import { useToast } from '../../hooks/useToast.js'
import { signOut } from '../../lib/auth.js'
import { useAuth } from '../../hooks/useAuth.js'
import { useSessionTimeout } from '../../hooks/useSessionTimeout.js'
import { readIdleTimeoutMs } from '../../utils/adminSecurity.js'
import { t } from '../../i18n/admin.js'
import { useBrands } from '../../hooks/useBrands.js'
import { useBrandCatalogue } from '../../hooks/useBrandCatalogue.js'
import { setBrandMaxItems } from '../../store/brandStore.js'
import { setCategoryBrand } from '../../utils/categoryStore.js'
import { setLinkBrand } from '../../store/linkStore.js'
import { setSettingsBrand } from '../../utils/settingsStore.js'
import { useAdminPresence, trackPresence, colorOf } from '../../utils/presence.js'
import { Search, Bag, Calendar, LogOut } from '../../components/icons.jsx'

/**
 * Admin shell
 * ────────────
 * Hidden from the storefront — no link points here. Tabs share one toast
 * instance so any child can call showToast via context-free props.
 */
/* 后台的中文标签在这里查表（`src/i18n/admin.js`）。前台一个 `t()` 都不引。 */
/* 登录后只有两个入口：查码 / 品牌大厅。
 * 商品库、档期都在品牌大厅里面，不在这里当一级 Tab。 */
const TABS = [
  { to: '/admin/lookup', label: '查询选品码', icon: Search },
  { to: '/admin/brands', label: '品牌大厅', icon: Bag },
]

export default function AdminLayout() {
  const { toasts, showToast } = useToast()
  const { user } = useAuth()
  const { pathname } = useLocation()
  /* 品牌在**子路由**里，父布局拿不到 useParams —— 用 useMatch 从路径读。 */
  const { brands, nameOf } = useBrands()
  const brandMatch = useMatch('/admin/brands/:brandId/*')
  const brandId = brandMatch?.params?.brandId || ''
  /* 面包屑末级：跟着路由走，一眼知道自己在哪一层。 */
  const adminCrumb = pathname.startsWith('/admin/lookup')
    ? '查询商品码'
    : pathname.startsWith('/admin/brands')
      ? brandId
        ? pathname.includes('/deals')
          ? '秒杀档期'
          : '商品库'
        : '品牌大厅'
      : pathname.startsWith('/admin/products')
        ? '全部商品'
        : pathname.startsWith('/admin/periods')
          ? '全部档期'
          : ''
  /* 分类 / 分组按品牌隔离：进某个品牌就只看这个品牌的那份。 */
  useEffect(() => {
    setCategoryBrand(brandId || '')
    setLinkBrand(brandId || '')
    setSettingsBrand(brandId || '')
    trackPresence({ brand: brandId || '' })
  }, [brandId])

  /* 在线的人：右上角显示名字，编辑同一商品时列表上会有点。 */
  const online = useAdminPresence({ email: user?.email || '' })
  const [onlineOpen, setOnlineOpen] = useState(false)
  const onlineRef = useRef(null)

  useEffect(() => {
    if (!onlineOpen) return undefined
    const onDown = (event) => {
      if (!onlineRef.current?.contains(event.target)) setOnlineOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [onlineOpen])

  const brandCatalogue = useBrandCatalogue(brandId || null)
  const brandEntry = brandId ? brands.find((brand) => brand.id === brandId) || null : null
  const saveBrandLimit = async (raw) => {
    if (!brandId) return
    try {
      await setBrandMaxItems(brandId, raw)
      showToast?.(raw === '' ? '已设为不限' : `上限已设为 ${raw} 件`, 'success')
    } catch (error) {
      showToast?.(error?.message || '保存失败', 'error')
    }
  }
  /* 当前品牌对象：品牌条的「选款上限」输入框要读它的 maxItems。 */

  /* Shield 3 — idle auto-logout. A public-machine guard: after 120 minutes of
     no real activity (click / key / scroll / touch — not hover) the session is
     dropped and the gate reclaims the screen. The timeout is the configurable
     constant; a test can shorten it via localStorage.adminIdleMs (capped) without
     touching production behaviour, because nobody sets that key for real. */
  const expiredRef = useRef(false)
  const handleSessionExpire = useCallback(() => {
    if (expiredRef.current) return
    expiredRef.current = true
    showToast?.(t('Session expired due to inactivity'), 'default', 2200)
    // Let the toast breathe for a beat before the gate takes over the screen.
    setTimeout(() => signOut(), 1600)
  }, [showToast])
  useSessionTimeout({ timeoutMs: readIdleTimeoutMs(), onExpire: handleSessionExpire })

  return (
    <div className="min-h-screen bg-cream">
      {/* The console is used sitting at a desk, so from `lg` up it uses the
          whole screen instead of staying phone-width. Pages that should stay
          narrow (lookup, developer) carry their own `max-w-*` on an inner
          wrapper, so they are unaffected by this. The storefront is a separate
          tree entirely — nothing here can reach it. */}
      <div className="mx-auto w-full max-w-3xl px-5 py-4 sm:py-6 lg:max-w-[1680px] lg:px-8">
        {/* Brand row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[15px]">
              <NavLink
                to="/admin"
                end
                className="font-semibold tracking-tight text-charcoal transition hover:text-charcoal/70"
              >
                {t('ADMIN CONSOLE')}
              </NavLink>
              <span aria-hidden="true" className="text-charcoal/30">›</span>
              {brandId && (
                <>
                  <NavLink
                    to="/admin/brands"
                    className="text-charcoal/70 transition hover:text-charcoal"
                  >
                    品牌大厅
                  </NavLink>
                  <span aria-hidden="true" className="text-charcoal/30">
                    ›
                  </span>
                </>
              )}
              <span className="text-charcoal/70">{adminCrumb}</span>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <a
              href="#/"
              className="text-[12px] text-charcoal-light transition hover:text-charcoal"
            >
              {t('← Storefront')}
            </a>

            {user?.email && (
              <span className="hidden max-w-[160px] truncate text-[12px] text-charcoal-light/70 sm:inline">
                {user.email}
              </span>
            )}

            {online.length > 0 && (
              <div ref={onlineRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => setOnlineOpen((open) => !open)}
                  aria-expanded={onlineOpen}
                  className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] text-emerald-700 transition hover:bg-emerald-100"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: colorOf(user?.email) }}
                  />
                  {new Set(online.map((peer) => peer.email)).size} 人在线中
                </button>

                {onlineOpen && (
                  <div className="absolute right-0 top-full z-30 mt-1.5 w-48 rounded-xl bg-white p-2 shadow-xl shadow-charcoal/10 ring-1 ring-charcoal/10">
                    <p className="px-1 pb-1 text-[10px] font-medium uppercase tracking-wider text-charcoal-light/60">
                      在线
                    </p>
                    <ul className="space-y-0.5">
                      {online
                        .filter(
                          (peer, index, list) => list.findIndex((item) => item.email === peer.email) === index,
                        )
                        .map((peer) => (
                        <li
                          key={peer.email}
                          className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-[12px] text-charcoal/80"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: colorOf(peer.email) }}
                          />
                          {peer.name}
                          {peer.brand && (
                            <span className="truncate text-[10px] text-charcoal-light/70">
                              · {nameOf(peer.brand)}
                            </span>
                          )}
                          {peer.editingSku && peer.batchCount === 0 && (
                            <span className="text-[10px] text-amber-600">编辑中</span>
                          )}
                          {peer.batchCount > 0 && (
                            <span className="text-[10px] text-amber-700">（批量 {peer.batchCount} 件）</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Ends the Supabase session; the gate re-appears immediately */}
              {/* 编辑商品时要能随手解码：右上角常驻入口 */}
            {pathname !== '/admin' && (
            <NavLink
              to={pathname.startsWith('/admin/lookup') ? '/admin/brands' : '/admin/lookup'}
              className="mr-1 flex items-center gap-1 rounded-full border border-charcoal/15 bg-white px-3 py-1.5 text-[12px] font-medium text-charcoal transition hover:border-charcoal/35"
            >
              <Search className="h-3.5 w-3.5" />
              {pathname.startsWith('/admin/lookup') ? '品牌大厅' : '查询商品码'}
            </NavLink>
            )}
            <button
              type="button"
              onClick={signOut}
              className="flex items-center gap-1 rounded-full bg-charcoal/[0.06] px-3 py-1.5 text-[12px] font-medium text-charcoal-light transition hover:bg-cream-dark hover:text-charcoal active:scale-95"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t('Log out')}
            </button>
          </div>
        </div>

        {brandId && (
          /* 品牌条吸顶：编辑靠下的商品时不用滚回顶部切档期。 */
          <div className="mt-2 -mx-5 px-5 sm:-mx-7 sm:px-7">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-white px-4 py-2 ring-1 ring-charcoal/20">
              <div className="min-w-0">
                <span className="text-[10px] uppercase tracking-[0.16em] text-charcoal-light/70">当前品牌</span>
                <div className="flex items-baseline gap-2">
                  <span className="truncate text-[15px] font-semibold text-charcoal">
                    {nameOf(brandId) || brandId}
                  </span>
                  {brandCatalogue?.products?.length > 0 && (
                    <span className="shrink-0 text-[12px] text-charcoal-light">
                      共 {brandCatalogue.products.length} 件商品
                    </span>
                  )}
                </div>
              </div>

              {/* 商品库 / 秒杀档期：滑动开关（两档，拇指滑动） */}
              <div className="flex items-center gap-2">
                <div className="relative flex rounded-full bg-cream-dark p-1">
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1 w-[calc(50%-4px)] rounded-full bg-charcoal transition-transform duration-200 ease-out"
                    style={{ transform: pathname.includes('/deals') ? 'translateX(100%)' : 'translateX(0)' }}
                  />
                  {[
                    { to: `/admin/brands/${brandId}/products`, label: '商品库' },
                    { to: `/admin/brands/${brandId}/deals`, label: '秒杀档期' },
                  ].map((tab) => {
                    const active = tab.to.endsWith('/deals')
                      ? pathname.includes('/deals')
                      : !pathname.includes('/deals')
                    return (
                      <NavLink
                        key={tab.to}
                        to={tab.to}
                        className={`relative z-10 rounded-full px-4 py-1.5 text-[12px] font-medium transition ${
                          active ? 'text-white' : 'text-charcoal/70 hover:text-charcoal'
                        }`}
                      >
                        {tab.label}
                      </NavLink>
                    )
                  })}
                </div>
                <Link
                  to="/admin/brands"
                  className="rounded-full bg-white px-3 py-1.5 text-[12px] font-medium text-charcoal ring-1 ring-charcoal/15 transition hover:ring-charcoal/35"
                >
                  切换品牌
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Tabs：只在大厅/首页显示；进了品牌控制台就收起，避免误跳。 */}
        {!brandId && pathname !== '/admin' && pathname !== '/admin/brands' && pathname !== '/admin/lookup' && (
        <nav className="mt-5 flex gap-1 rounded-full border border-charcoal/15 bg-white p-1">
          {TABS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13.5px] font-medium transition ${
                  isActive
                    ? 'bg-charcoal text-white'
                    : 'text-charcoal/70 hover:text-charcoal'
                }`
              }
            >
              <Icon className="h-3.5 w-3.5" />
              {t(label)}
            </NavLink>
          ))}
        </nav>
        )}

        <div className="mt-7">
          {/* keyed on the path so switching tabs clears a previous crash */}
          <ErrorBoundary key={pathname} compact label="This tab">
            <Outlet context={{ showToast }} />
          </ErrorBoundary>
        </div>
      </div>

      <Toast toasts={toasts} position="bottom" />
    </div>
  )
}
