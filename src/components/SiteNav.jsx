import { useEffect, useRef, useState } from 'react'
import SearchBox from './SearchBox.jsx'
import { Close, Search } from './icons.jsx'
import { CAMPAIGN_TAB, DEALS_TAB, DEAL_BUCKETS, REGULAR_DEALS_LABEL } from '../utils/deal.js'
import { FEATURED_VIEW, HOLIDAY_TAB_DEFAULT_LABEL, TAG_VIEW } from '../utils/navViews.js'
import BrandMark from './BrandMark.jsx'
import { groupShopCategories } from '../utils/shopGroups.js'

/**
 * Site navigation
 * ───────────────
 * 顶部唯一的筛选入口：`Sale · Shop · INSPO · New · Bestseller · Holiday`。
 * 它渲染在 `Header` 的顶栏里（和 Logo 同一行），所以滚动时整条顶栏一起吸顶。
 *
 * 单选，不是多选
 * ──────────────
 * 每一层都只有一个选中值：
 *
 *   Sale  ── Limited Deals   ── All deals / Active now / Upcoming
 *         └ Black Friday     ── All deals / 10-20% / 20-30% / 30-40% / 40%+
 *   Shop  ── All products / Tops / Bottoms …
 *
 * 点一个新的就替换旧的，菜单随即收起。多选会让"我现在到底在看什么"变得模糊，
 * 而运营的描述一直是"我要看这一档"。
 */

/* 三个标签入口。节日那枚的名字来自 settings（`holiday_label`），换季时运营
 * 在后台改一次就够 —— 所以这里不能写死 "Holiday Picks"。 */
function tagItemsOf(holidayLabel) {
  return [
    { value: TAG_VIEW.NEW, label: 'New' },
    { value: TAG_VIEW.BESTSELLER, label: 'Bestseller' },
    { value: TAG_VIEW.HOLIDAY, label: holidayLabel || HOLIDAY_TAB_DEFAULT_LABEL },
  ]
}

const BUCKET_OPTIONS = [{ id: 'all', label: 'All deals' }, ...DEAL_BUCKETS]
const STATE_OPTIONS = [
  { id: 'all', label: 'All deals' },
  { id: 'active', label: 'Active now' },
  { id: 'upcoming', label: 'Upcoming' },
]

export default function SiteNav({
  hiddenTags = [],
  hiddenGroups = [],
  navTags = [],
  hideDesktopSearch = false,
  brands = [],
  showBrands = false,
  brandIds = [],
  onBrandChange,
  categories = [],
  categoryGroups = {},
  categoryGroupOrder = [],
  categoryCounts = {},
  active,
  onChange,
  total = 0,
  query = '',
  onQueryChange,
  dealsCount = 0,
  campaignCount = 0,
  campaignLabel = '',
  tagCounts = {},
  bucketCounts = null,
  dealStateCounts = null,
  saleZone = null,
  dealState = null,
  dealBucket = null,
  onPickDealState,
  onPickDealBucket,
  holidayLabel = HOLIDAY_TAB_DEFAULT_LABEL,
  homeTick = 0,
}) {
  const [openMenu, setOpenMenu] = useState(null) // 'sale' | 'shop' | null
  /* 一级分类入口（TOPS / BOTTOMS / SETS & DRESSES / TRENDING）的下拉 */
  const [openGroupMenu, setOpenGroupMenu] = useState(null)
  const [openSub, setOpenSub] = useState(null) // 'deals' | 'campaign' | null
  const [drawer, setDrawer] = useState(false)
  const [mobileSearch, setMobileSearch] = useState(false)
  /* Shop 的两级菜单：默认全部折叠，点大分类才展开它的下级。 */
  const [openShopGroup, setOpenShopGroup] = useState(null)
  /* 手机抽屉：分段与分组都用 +/- 控制，默认全部收起（Free People 那种）。 */
  const [drawerOpen, setDrawerOpen] = useState({})

  const toggleDrawer = (key) =>
    setDrawerOpen((current) => ({ ...current, [key]: !current[key] }))
  const menuRootRef = useRef(null)
  /* 悬停关闭要延迟：从 SHOP 按钮移到面板之间会经过顶栏空白，立刻关会让
   * 菜单"还没到就没了"。进入按钮或面板时把计时器取消。 */
  const shopCloseTimer = useRef(null)

  const cancelShopClose = () => {
    if (shopCloseTimer.current) {
      clearTimeout(shopCloseTimer.current)
      shopCloseTimer.current = null
    }
  }

  const scheduleShopClose = () => {
    cancelShopClose()
    shopCloseTimer.current = setTimeout(() => {
      setOpenMenu(null)
      setOpenSub(null)
      shopCloseTimer.current = null
    }, 200)
  }

  /* 前台打开筛选器时会广播这个事件：两个全屏面板不能同时开着。 */
  useEffect(() => {
    const close = () => setDrawer(false)
    window.addEventListener('close-site-drawer', close)
    return () => window.removeEventListener('close-site-drawer', close)
  }, [])

  /* 抽屉打开时锁住页面滚动，避免背景跟着滚。 */
  useEffect(() => {
    if (!drawer) return undefined
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [drawer])

  useEffect(() => {
    if (!drawer && !openMenu) return undefined
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setDrawer(false)
      setOpenMenu(null)
      setOpenSub(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawer, openMenu])

  /* 点菜单外面才收起（悬停在菜单里怎么移都不关，见下面的 onMouseLeave）。 */
  useEffect(() => {
    if (!openMenu) return undefined
    const onPointerDown = (event) => {
      if (menuRootRef.current?.contains(event.target)) return
      setOpenMenu(null)
      setOpenSub(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [openMenu])

  /* 视图一变就收起菜单：点 logo、点分类、点 INSPO…… 都算"点好了"。 */
  useEffect(() => {
    setDrawer(false)
    setOpenMenu(null)
    setOpenSub(null)
  }, [active, homeTick])

  const closeAll = () => {
    setOpenMenu(null)
    setOpenSub(null)
    setDrawer(false)
    setMobileSearch(false)
  }

  const select = (value) => {
    onChange?.(value)
    closeAll()
  }

  const selectDealState = (id) => {
    onPickDealState?.(id)
    onChange?.(DEALS_TAB)
    closeAll()
  }

  const selectDealBucket = (id) => {
    onPickDealBucket?.(id)
    onChange?.(CAMPAIGN_TAB)
    closeAll()
  }

  /* 固定导航顺序：类名必须是字面量，Tailwind 才会生成对应 CSS。 */
  /* 固定顺序：SALE → NEW → BESTSELLER → AMAZON'S CHOICE → 节日 → 常规分组 → BRANDS */
  const NAV_ORDER_CLASS = {
    sale: 'order-1',
    new: 'order-2',
    bestseller: 'order-3',
    amazon: 'order-4',
    christmas: 'order-5',
  }
  const tagOrderClass = (value) =>
    value === TAG_VIEW.NEW
      ? NAV_ORDER_CLASS.new
      : value === TAG_VIEW.BESTSELLER
        ? NAV_ORDER_CLASS.bestseller
        : value === TAG_VIEW.HOLIDAY
          ? NAV_ORDER_CLASS.christmas
          : ''

  const hasCampaign = campaignCount > 0
  /* 数量为 0 的标签入口不显示 —— 点进去是空页的入口看起来像筛选坏了。 */
  const hiddenTagSet = new Set((hiddenTags || []).map((name) => String(name).toLowerCase()))
    const visibleTags = tagItemsOf(holidayLabel).filter(
    (item) => (tagCounts[item.value] || 0) > 0 && !hiddenTagSet.has(item.label.toLowerCase()),
  )
  const campaignName = campaignLabel || 'Campaign'
  const shopItems = [
    { value: 'All', label: 'All products', count: total },
    ...categories.map((category) => ({
      value: category,
      label: category,
      count: categoryCounts[category] || 0,
    })),
  ]

  /* 两级菜单的数据：大分类 → 具体分类。默认全部折叠。 */
  const shopGroups = groupShopCategories(
    categories,
    categoryCounts,
    categoryGroups,
    categoryGroupOrder,
  )


  /* 分类入口 = 后台建的分组本身（不再写死 TOPS/BOTTOMS/…）。
   * · 各品牌 BD 在「分类与分组」里新建什么分组，这里就出现什么入口；
   * · 顺序取分组排序，空的 / 被隐藏的分组自动不渲染；
   * · 全部品牌视图不展示分类入口（那里用品牌分区 + 筛选项汇总）。 */
  const hiddenGroupSet = new Set((hiddenGroups || []).map((name) => String(name).toLowerCase()))
  const NAV_CATEGORY_MENUS = brandIds.length
    ? shopGroups
        .filter((group) => group.items?.length && !hiddenGroupSet.has(String(group.title).toLowerCase()))
        .map((group) => ({
          id: String(group.title).toLowerCase().replace(/s+/g, '-'),
          label: String(group.title).toUpperCase(),
          group,
        }))
    : []

  /* 点 SALE 本身 = 进第一个**有商品**的专区。 */
  const firstSaleWithItems = [
    { value: DEALS_TAB, count: dealsCount },
    { value: CAMPAIGN_TAB, count: campaignCount },
  ].find((item) => item.count > 0)

  const isActive = (value) => active === value
  const shopActive = categories.includes(active)
  const saleActive = active === DEALS_TAB || active === CAMPAIGN_TAB

  const menuClass = (on, accent = false) =>
    `inline-flex items-center gap-1 py-2 text-[13px] font-medium uppercase tracking-[0.08em] transition-colors ${
      accent
        ? on
          ? 'text-red-700 underline decoration-2 underline-offset-[10px]'
          : 'text-red-600 hover:text-red-700 hover:underline hover:decoration-2 hover:underline-offset-[10px]'
        : on
          ? 'text-charcoal underline decoration-2 underline-offset-[10px]'
          : 'text-charcoal-light hover:text-charcoal hover:underline hover:decoration-2 hover:underline-offset-[10px]'
    }`

  const rowClass = (on) =>
    `flex w-full items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-[13px] transition ${
      on ? 'bg-cream-dark font-medium text-charcoal' : 'text-charcoal/75 hover:bg-cream-dark/60'
    }`

  /* Shop 面板的行：hover / 选中都是**文字下划线**，不铺背景 —— 一整列灰底
   * 看起来像按钮，和 SHOP 这种"目录"语义不符。 */
  const shopRowClass = (on) =>
    `flex w-full items-center justify-between gap-2 border-b px-1 py-2 text-left text-[13px] leading-snug transition ${
      on
        ? 'border-charcoal/35 font-medium text-charcoal'
        : 'border-transparent text-charcoal/75 hover:border-charcoal/35 hover:text-charcoal'
    }`

  const countOf = (n) => (
    <span className="shrink-0 text-[10px] tabular-nums text-charcoal-light/60">{n}</span>
  )

  return (
    <>
      {/* ── 桌面：横排菜单 ── */}
      <div ref={menuRootRef} className="hidden w-full min-w-0 items-center justify-center gap-5 lg:flex xl:gap-7">
        <div
          className={`relative order-1 ${
            dealsCount > 0 || campaignCount > 0 ? "" : "hidden"
          }`}
          onMouseEnter={() => setOpenGroupMenu('sale')}
        >
          <button
            type="button"
            onClick={() => (firstSaleWithItems ? select(firstSaleWithItems.value) : setOpenGroupMenu('sale'))}
            aria-haspopup="true"
            aria-expanded={openMenu === 'sale'}
            className={menuClass(saleActive, true)}
          >
            Sale
          </button>

          {openMenu === 'sale' && (
            <div className="absolute left-0 top-full z-40 w-64 pt-1">
              <div className="rounded-xl bg-white p-1.5 shadow-xl shadow-charcoal/10 ring-1 ring-charcoal/10">
                {dealsCount > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => select(DEALS_TAB)}
                      onMouseEnter={() => setOpenSub('deals')}
                      onFocus={() => setOpenSub('deals')}
                      aria-haspopup="true"
                      aria-expanded={openSub === 'deals'}
                      className={rowClass(isActive(DEALS_TAB))}
                    >
                      <span className="min-w-0 truncate">{REGULAR_DEALS_LABEL}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {countOf(dealsCount)}
                        <span aria-hidden="true" className="text-[9px] text-charcoal-light/50">
                          ›
                        </span>
                      </span>
                    </button>

                    {openSub === 'deals' && (
                      <div className="absolute left-full top-0 z-40 ml-1 w-44">
                        <div className="rounded-xl bg-white p-1.5 shadow-xl shadow-charcoal/10 ring-1 ring-charcoal/10">
                          {STATE_OPTIONS.map((option) => {
                            const on = (dealState || 'all') === option.id
                            const count =
                              option.id === 'all' ? dealsCount : dealStateCounts?.[option.id]
                            return (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => selectDealState(option.id)}
                                aria-pressed={on}
                                className={rowClass(on)}
                              >
                                <span className="min-w-0 truncate">{option.label}</span>
                                {Number.isFinite(count) ? (
                                  countOf(count)
                                ) : (
                                  <span className="text-[9px] text-charcoal-light/30">–</span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

          <div className="mt-1 border-t border-charcoal/15 pt-1">
        {visibleTags.map((item) => (
          <DrawerItem
            key={item.value}
            label={item.label}
            count={tagCounts[item.value] || 0}
            active={isActive(item.value)}
            onClick={() => select(item.value)}
          />
        ))}
          {(tagCounts?.[TAG_VIEW.AMAZON] || 0) > 0 && (
            <DrawerItem
              label="AMAZON'S CHOICE"
              count={tagCounts[TAG_VIEW.AMAZON]}
              active={isActive(TAG_VIEW.AMAZON)}
              onClick={() => select(TAG_VIEW.AMAZON)}
            />
          )}
          </div>

                {hasCampaign && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => select(CAMPAIGN_TAB)}
                      onMouseEnter={() => setOpenSub('campaign')}
                      onFocus={() => setOpenSub('campaign')}
                      aria-haspopup="true"
                      aria-expanded={openSub === 'campaign'}
                      className={rowClass(active === CAMPAIGN_TAB)}
                    >
                      <span className="min-w-0 truncate">{campaignName}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {countOf(campaignCount)}
                        <span aria-hidden="true" className="text-[9px] text-charcoal-light/50">
                          ›
                        </span>
                      </span>
                    </button>

                    {openSub === 'campaign' && (
                      <div className="absolute left-full top-0 z-40 ml-1 w-44">
                        <div className="rounded-xl bg-white p-1.5 shadow-xl shadow-charcoal/10 ring-1 ring-charcoal/10">
                          {BUCKET_OPTIONS.map((option) => {
                            const on = (dealBucket || 'all') === option.id
                            const count =
                              option.id === 'all' ? campaignCount : bucketCounts?.[option.id]
                            return (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => selectDealBucket(option.id)}
                                aria-pressed={on}
                                className={rowClass(on)}
                              >
                                <span className="min-w-0 truncate">{option.label}</span>
                                {Number.isFinite(count) ? (
                                  countOf(count)
                                ) : (
                                  <span className="text-[9px] text-charcoal-light/30">–</span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div
          className="relative hidden"
          onMouseEnter={() => {
            cancelShopClose()
            setOpenMenu('shop')
          }}
          onMouseLeave={scheduleShopClose}
        >
          <button
            type="button"
            onClick={() => {
              /* 点 Shop = 进入该品牌下的全部商品；悬停仍然展开二级菜单。 */
              select('All')
              closeAll()
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
            aria-haspopup="true"
            aria-expanded={openMenu === 'shop'}
            className={menuClass(shopActive)}
          >
            Shop
          </button>

                              {openMenu === 'shop' && (
            /* 整行下拉：fixed 到顶栏下面，横向铺满屏幕。
             * 左边一级分类、右边二级分类；没有选中任何一级时，右侧留白。 */
            <div
              className="nav-drop fixed inset-x-0 z-40"
              style={{ top: 'var(--site-nav-h, 4rem)' }}
              onMouseEnter={cancelShopClose}
              onMouseLeave={scheduleShopClose}
            >
              <div className="border-b border-charcoal/10 bg-white shadow-xl shadow-charcoal/5">
                <div className="mx-auto flex w-full max-w-[88rem] gap-8 px-5 py-5 sm:px-8">
                  {/* 一级分类 */}
                  <div className="w-56 shrink-0 border-r border-charcoal/[0.08] pr-3">
                    <button
                      type="button"
                      onClick={() => select('All')}
                      className={shopRowClass(isActive('All'))}
                    >
                      <span>All products</span>
                      {countOf(total)}
                    </button>

                    {[...shopGroups]
          .sort((a, b) => {
            const order = ['trending', 'tops', 'bottoms', 'sets']
            const rank = (title) => {
              const index = order.findIndex((key) => String(title).toLowerCase().startsWith(key))
              return index === -1 ? 99 : index
            }
            return rank(a.title) - rank(b.title)
          })
          .map((group) => {
                      const activeGroup = openShopGroup === group.title
                      return (
                        <button
                          key={group.title}
                          type="button"
                          onMouseEnter={() => setOpenShopGroup(group.title)}
                          onFocus={() => setOpenShopGroup(group.title)}
                          onClick={() =>
                            setOpenShopGroup((current) =>
                              current === group.title ? null : group.title,
                            )
                          }
                          aria-expanded={activeGroup}
                          className={shopRowClass(activeGroup)}
                        >
                          <span className="truncate">{group.title}</span>
                          <span className="flex shrink-0 items-center gap-1">
                            {countOf(group.total)}
                            <span
                              aria-hidden="true"
                              className="text-[9px] text-charcoal-light/50"
                            >
                              ›
                            </span>
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {/* 二级分类：没有选中一级时这里就是空白 */}
                  <div className="min-h-[14rem] min-w-0 flex-1">
                    {shopGroups
                      .filter((group) => group.title === openShopGroup)
                      .map((group) => (
                        <div key={group.title}>
                          <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-charcoal-light/60">
                            {group.title}
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-x-8 gap-y-0.5 xl:grid-cols-3">
                            {group.items.map((item) => (
                              <button
                                key={item.value}
                                type="button"
                                onClick={() => select(item.value)}
                                aria-pressed={isActive(item.value)}
                                className={shopRowClass(isActive(item.value))}
                              >
                                <span className="min-w-0 break-words leading-snug">
                                  {item.label}
                                </span>
                                {countOf(item.count)}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {NAV_CATEGORY_MENUS.map((entry, index) => {
          const open = openGroupMenu === entry.id
          return (
            <div
              key={entry.id}
              className="relative"
              style={{ order: 6 + index }}
              onMouseEnter={() => setOpenGroupMenu(entry.id)}
            >
              <button
                type="button"
                onClick={() => {
                  select(`group:${entry.group.title}`)
                  setOpenGroupMenu(null)
                }}
                aria-haspopup="true"
                aria-expanded={open}
                className={`inline-flex items-center gap-1 py-2 text-[13px] font-medium uppercase tracking-[0.08em] transition-colors ${
                  open ? 'text-charcoal' : 'text-charcoal-light hover:text-charcoal'
                }`}
              >
                {entry.label}
                <span aria-hidden="true" className="text-[12px]">▾</span>
              </button>

            </div>
          )
        })}

        {/* 整行下拉：参考独立站的做法 —— 面板铺满宽度、下方压一层半透明遮罩 */}
        {openGroupMenu &&
          (() => {
            const isSale = openGroupMenu === 'sale'
            const isBrands = openGroupMenu === 'brands'
            const active = isSale ? null : NAV_CATEGORY_MENUS.find((entry) => entry.id === openGroupMenu)
            if (!isSale && !isBrands && !active) return null
            return (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => setOpenGroupMenu(null)}
                  className="ds-veil-in fixed inset-0 top-[var(--site-nav-h,4rem)] z-30 bg-charcoal/25"
                />
                <div
                  className="ds-mega-in fixed inset-x-0 top-[var(--site-nav-h,4rem)] z-40 border-b border-charcoal/15 bg-white shadow-xl shadow-charcoal/10"
                  onMouseLeave={() => setOpenGroupMenu(null)}
                >
                  <div className="mx-auto w-full max-w-[88rem] px-5 py-7 sm:px-8">
                    {isBrands ? (
                      <div className="grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-3 lg:grid-cols-4">
                        {brands.map((brand) => {
                          const activeBrand = (brandIds || []).includes(brand.id)
                          return (
                            <button
                              key={brand.id}
                              type="button"
                              onClick={() => {
                                onBrandChange?.([brand.id])
                                setOpenGroupMenu(null)
                              }}
                              className="py-1.5 text-left transition hover:opacity-70"
                            >
                              <span className="text-[13px] font-medium uppercase tracking-[0.06em]">
                                {brand.name}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    ) : isSale ? (
                      <div className="grid grid-cols-2 gap-x-16 gap-y-2 sm:grid-cols-4">
                        {/* SALE 面板只放"状态"（All deals / Active now / Upcoming）；
                            折扣档位属于筛选器，放在左侧 DISCOUNT 里。 */}
                        {STATE_OPTIONS.map((option) => ({
                          key: option.id,
                          label: option.label,
                          count: option.id === 'all' ? dealsCount : dealStateCounts?.[option.id],
                          onClick: () => selectDealState(option.id),
                        })).map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => {
                              item.onClick?.()
                              setOpenGroupMenu(null)
                            }}
                            className="flex items-baseline justify-between gap-3 py-2 text-left text-[13px] uppercase tracking-[0.06em] text-charcoal transition hover:opacity-70"
                          >
                            <span>{item.label}</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                    <ul
                      className="grid grid-flow-col gap-x-10 gap-y-3"
                      style={{ gridTemplateRows: 'repeat(8, minmax(0, max-content))' }}
                    >
                      {active.group.items.map((item) => (
                        <li key={item.value}>
                          <button
                            type="button"
                            onClick={() => {
                              select(item.value)
                              setOpenGroupMenu(null)
                            }}
                            className="text-[13px] uppercase tracking-[0.08em] text-charcoal transition hover:opacity-70"
                          >
                            {item.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                    )}
                  </div>
                </div>
              </>
            )
          })()}


        {navTags.map((item) => {
          const value = `tag:${item.name}`
          const on = active === value
          return (
            <button
              key={item.name}
              type="button"
              onClick={() => select(value)}
              aria-pressed={on}
              className={`inline-flex items-center py-2 text-[13px] font-medium uppercase tracking-[0.08em] transition-colors ${
                on ? 'text-charcoal' : 'text-charcoal-light hover:text-charcoal'
              }`}
            >
              {item.name}
            </button>
          )
        })}

        <button
          type="button"
          onMouseEnter={() => setOpenGroupMenu('brands')}
          onClick={() => setOpenGroupMenu(openGroupMenu === 'brands' ? null : 'brands')}
          aria-haspopup="true"
          aria-expanded={openGroupMenu === 'brands'}
          style={{ order: 99 }}
          className={`${showBrands ? 'inline-flex' : 'hidden'} items-center gap-1 py-2 text-[13px] font-medium uppercase tracking-[0.08em] transition-colors ${
            openGroupMenu === 'brands' ? 'text-charcoal' : 'text-charcoal-light hover:text-charcoal'
          }`}
        >
          Brands
          <span aria-hidden="true" className="text-[12px]">▾</span>
        </button>

        {[...visibleTags]
          .sort(
            (a, b) =>
              [TAG_VIEW.NEW, TAG_VIEW.BESTSELLER, TAG_VIEW.HOLIDAY].indexOf(a.value) -
              [TAG_VIEW.NEW, TAG_VIEW.BESTSELLER, TAG_VIEW.HOLIDAY].indexOf(b.value),
          )
          .map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => select(item.value)}
            aria-pressed={isActive(item.value)}
            className={`${menuClass(isActive(item.value))} ${tagOrderClass(item.value)}`}
          >
            {item.label}
          </button>
        ))}

        {(tagCounts?.[TAG_VIEW.AMAZON] || 0) > 0 && (
          <button
            type="button"
            onClick={() => select(TAG_VIEW.AMAZON)}
            aria-pressed={isActive(TAG_VIEW.AMAZON)}
            className={`${menuClass(isActive(TAG_VIEW.AMAZON))} ${NAV_ORDER_CLASS.amazon}`}
          >
            AMAZON'S CHOICE
          </button>
        )}
      </div>


      {/* ── 手机：搜索 + 汉堡 ── */}
      <div className="ml-auto flex items-center gap-1 lg:hidden">
        <button
          type="button"
          onClick={() => {
            setMobileSearch((open) => !open)
            setDrawer(false)
          }}
          aria-label={mobileSearch ? 'Close search' : 'Search'}
          aria-expanded={mobileSearch}
          className="flex h-9 w-9 items-center justify-center rounded-full text-charcoal transition hover:bg-cream-dark"
        >
          <Search className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDrawer((open) => !open)
            setMobileSearch(false)
          }}
          aria-label={drawer ? 'Close menu' : 'Open menu'}
          aria-expanded={drawer}
          className="-mr-1 flex h-9 w-9 items-center justify-center rounded-full text-charcoal transition hover:bg-cream-dark"
        >
          {drawer ? (
            <Close className="h-4 w-4" />
          ) : (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
              className="h-4 w-4"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          )}
        </button>
      </div>

      {/* ── 手机搜索行 ── */}
      {mobileSearch && (
        <div className="absolute inset-x-0 top-full z-50 border-t border-charcoal/[0.07] bg-cream px-5 py-2.5 shadow-lg shadow-charcoal/5 lg:hidden">
          <SearchBox value={query} onChange={onQueryChange} />
        </div>
      )}

      {/* ── 手机抽屉：常驻挂载，向右滑出 ── */}
      <div
        aria-hidden={!drawer}
        className={`fixed inset-x-0 z-50 overflow-y-auto border-t border-charcoal/15 bg-white transition-[transform,opacity] duration-300 ease-out ${drawer ? 'translate-x-0 opacity-100' : 'pointer-events-none translate-x-full opacity-0'}`}
          style={{ top: 'var(--site-nav-h, 3.5rem)', bottom: 0 }}
      >
        <div className="px-5 pb-6 pt-3">

            {dealsCount > 0 && (
              <DrawerItem
                label={REGULAR_DEALS_LABEL}
                count={dealsCount}
                active={isActive(DEALS_TAB)}
                onClick={() => select(DEALS_TAB)}
              />
            )}
            {dealsCount > 0 && (
              <div className="mb-1 ml-3 border-l border-charcoal/10 pl-3">
                {STATE_OPTIONS.map((option) => {
                  const on = (dealState || 'all') === option.id
                  const count = option.id === 'all' ? dealsCount : dealStateCounts?.[option.id]
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => selectDealState(option.id)}
                      aria-pressed={on}
                      className={`flex w-full items-center justify-between gap-2 py-2 text-left text-[14px] transition ${
                        on ? 'font-medium text-charcoal' : 'text-charcoal/60'
                      }`}
                    >
                      <span className="min-w-0 truncate">{option.label}</span>
                      <span className="text-[10px] tabular-nums text-charcoal-light/50">
                        {Number.isFinite(count) ? count : '–'}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

        {hasCampaign && (
          <DrawerGroup
            title={campaignName}
            open={Boolean(drawerOpen.deals)}
            onToggle={() => toggleDrawer('deals')}
          >
            <DrawerItem
              label="All deals"
              count={campaignCount}
              active={active === CAMPAIGN_TAB && (dealBucket || 'all') === 'all'}
              onClick={() => selectDealBucket('all')}
            />
            {BUCKET_OPTIONS.filter((option) => option.id !== 'all').map((option) => {
              const on = (dealBucket || 'all') === option.id
              const count = bucketCounts?.[option.id]
              return (
                <DrawerItem
                  key={option.id}
                  label={option.label}
                  count={Number.isFinite(count) ? count : '–'}
                  active={on}
                  onClick={() => selectDealBucket(option.id)}
                />
              )
            })}
          </DrawerGroup>
        )}

          {/* 标签入口（NEW / BESTSELLER / 节日）：与桌面同一套顺序 */}
          {[...visibleTags]
            .sort(
              (a, b) =>
                [TAG_VIEW.NEW, TAG_VIEW.BESTSELLER, TAG_VIEW.HOLIDAY].indexOf(a.value) -
                [TAG_VIEW.NEW, TAG_VIEW.BESTSELLER, TAG_VIEW.HOLIDAY].indexOf(b.value),
            )
            .map((item) => (
              <DrawerItem
                key={item.value}
                label={item.label}
                count={tagCounts[item.value] || 0}
                active={isActive(item.value)}
                onClick={() => select(item.value)}
              />
            ))}
          {(tagCounts?.[TAG_VIEW.AMAZON] || 0) > 0 && (
            <DrawerItem
              label="AMAZON'S CHOICE"
              count={tagCounts[TAG_VIEW.AMAZON]}
              active={isActive(TAG_VIEW.AMAZON)}
              onClick={() => select(TAG_VIEW.AMAZON)}
            />
          )}

            <DrawerItem
              label="All products"
              count={total}
              active={isActive('All')}
              onClick={() => select('All')}
            />
            {shopGroups.map((group) => {
              const expanded = openShopGroup === group.title
              return (
                <div key={group.title}>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenShopGroup((current) =>
                        current === group.title ? null : group.title,
                      )
                    }
                    aria-expanded={expanded}
                    className={`flex w-full items-center justify-between gap-2 py-2.5 text-left text-[13px] transition ${
                      expanded ? 'font-medium text-charcoal' : 'text-charcoal/75'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span aria-hidden="true" className="text-[15px] leading-none text-charcoal/60">
                        {expanded ? '－' : '＋'}
                      </span>
                      <span className="truncate">{group.title}</span>
                    </span>
                    <span className="text-[10.5px] tabular-nums text-charcoal-light/60">
                      {group.total}
                    </span>
                  </button>

                  {expanded && (
                    <div className="ml-4 border-l border-charcoal/10 pl-3">
                      {group.items.map((item) => (
                        <DrawerItem
                          key={item.value}
                          label={item.label}
                          count={item.count}
                          active={isActive(item.value)}
                          onClick={() => select(item.value)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )
            })}


            {/* 品牌区放在抽屉最底部：滑到最底才出现，像页脚 */}
              {/* 品牌：抽屉最底部的横幅块（无折叠标题），点一下即过滤 */}
              <div className="mt-4 border-t border-charcoal/15 pb-28 pt-4">
                <div className="grid grid-cols-2 gap-2">
                  {brandIds.length !== 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        onBrandChange?.([])
                        closeAll()
                      }}
                      className="flex h-14 items-center justify-center rounded-xl bg-white px-2 text-[11px] font-medium uppercase tracking-[0.14em] text-charcoal/70 ring-1 ring-charcoal/10 transition active:scale-[0.99]"
                    >
                      All
                    </button>
                  )}
                  {brands
                    .filter((brand) => brandIds.length === 0)
                    .map((brand) => {
                      const active = brandIds.includes(brand.id)
                      return (
                        <button
                          key={brand.id}
                          type="button"
                          onClick={() => {
                            onBrandChange?.([brand.id])
                            closeAll()
                          }}
                          aria-pressed={active}
                          className={`flex h-14 items-center justify-center rounded-xl bg-white px-3 ring-1 transition active:scale-[0.99] ${active ? 'ring-charcoal/60' : 'ring-charcoal/10'}`}
                        >
                          <img
                            src={brand.logoUrl || `/brands/${brand.id}.png`}
                            alt={brand.name}
                            className="max-h-6 w-auto max-w-full object-contain"
                          />
                        </button>
                      )
                    })}
                </div>
              </div>
        </div>
      </div>
    </>
  )
}

function DrawerGroup({ title, open, onToggle, children }) {
  return (
    <div className="border-b border-charcoal/[0.06] first:border-t first:border-t-charcoal/[0.06]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 py-3 text-left"
      >
        <span className="text-[13px] font-medium text-charcoal/75">
          {title}
        </span>
        <span aria-hidden="true" className="text-[15px] leading-none text-charcoal/60">
          {open ? '－' : '＋'}
        </span>
      </button>
      {open && <div className="flex flex-col pb-2">{children}</div>}
    </div>
  )
}

function DrawerItem({ label, count, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center justify-between gap-2 py-2.5 text-left text-[14px] transition last:border-b-0 ${
        active ? 'font-medium text-charcoal' : 'text-charcoal/75'
      }`}
    >
      <span className="min-w-0 truncate">{label}</span>
      <span className="shrink-0 text-[12px] tabular-nums text-charcoal/40">{count}</span>
    </button>
  )
}
