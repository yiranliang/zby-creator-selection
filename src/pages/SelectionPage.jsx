import { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react'
import Header from '../components/Header.jsx'
import { brandConfig } from '../data/products.js'
import { parseBrandParam, filterByBrand, withBrandParam } from '../utils/brand.js'
import { useBrands } from '../hooks/useBrands.js'
import SiteNav from '../components/SiteNav.jsx'
import SearchBox from '../components/SearchBox.jsx'
import ProductGrid from '../components/ProductGrid.jsx'
import { colourSwatchStyle } from '../data/colourSwatch.js'
import { sizedImage } from '../utils/image.js'
import ProductDetail from '../components/ProductDetail.jsx'
import FeaturedSection from '../components/FeaturedSection.jsx'
import { Sparkle } from '../components/icons.jsx'
import CartDrawer from '../components/CartDrawer.jsx'
import BottomBar from '../components/BottomBar.jsx'
import PullToRefresh from '../components/PullToRefresh.jsx'
import FlyingToCart from '../components/FlyingToCart.jsx'
import SurpriseMeButton from '../components/SurpriseMeButton.jsx'
import { refresh as refreshCatalogue } from '../store/productStore.js'
import CodeModal from '../components/CodeModal.jsx'
import Toast from '../components/Toast.jsx'
import StaffAccess from '../components/StaffAccess.jsx'
import OnboardingGuide from '../components/OnboardingGuide.jsx'
import { useCatalogueStatus } from '../hooks/useProducts.js'
import { useCatalogueIndex, useProductRows } from '../hooks/useCatalogueIndex.js'
import { useSelection } from '../hooks/useSelection.js'
import { useToast } from '../hooks/useToast.js'
import { useAmazonLinks } from '../hooks/useAmazonLinks.js'
import { getInfluencerRef } from '../utils/storage.js'
import { generateCodeFromLines, saveRecord } from '../utils/code.js'
import { UNCATEGORISED, loadProducts, getCatalogueError, isCatalogueLight } from '../store/productStore.js'
import { setSettingsBrand, getRawSettingValue } from '../utils/settingsStore.js'
import { setCategoryBrand } from '../utils/categoryStore.js'
import { setLinkBrand } from '../store/linkStore.js'
import { amazonUrlFor, listingKnownFor } from '../store/linkStore.js'
import {
  useCategories,
  useCategoryGroups,
  useCategoryGroupList,
} from '../hooks/useCategories.js'
import { useSettings } from '../hooks/useSettings.js'
import { isComplete } from '../utils/lines.js'
import { isSoldOut } from '../utils/soldOut.js'
import { isTeaser } from '../utils/teaser.js'
import {
  BADGE_ZONE,
  CAMPAIGN_TAB,
  DEALS_TAB,
  DEAL_BUCKETS,
  bucketCountsOf,
  campaignOrder,
  campaignTabLabelOf,
  cardTickDelay,
  dealPhase,
  dealsOrder,
  filterDeals,
  isCampaignDeal,
  matchesSaleFilter,
  soonestDealMs,
} from '../utils/deal.js'
import { hasSeenGuide, markGuideSeen, shouldAutoOpen } from '../utils/guide.js'
import { mulberry32, nextSeed, pickFeatured } from '../utils/featured.js'
import {
  applyCategoryPins,
  storefrontOrder,
  filterCatalogue,
  slicePage,
  nextLimit,
  hasMore,
} from '../utils/catalogue.js'
import { pageSizeFor } from '../utils/grid.js'
import { useGridColumns } from '../hooks/useGridColumns.js'
import { useDealSlots } from '../hooks/useDealSlots.js'
import { applyDealSlots } from '../utils/dealSlots.js'
import {
  HOLIDAY_TAB_DEFAULT_LABEL,
  FEATURED_SIZE_DEFAULT,
  FEATURED_SIZE_MAX,
  FEATURED_SIZE_MIN,
  FEATURED_SIZE_STEP,
  FEATURED_VIEW,
  TAG_VIEW,
  clampFeaturedSize,
  buildTagIndex,
  isTagView,
  tagViewCount,
  tagViewProducts,
} from '../utils/navViews.js'

/**
 * Sold-out check that folds "no ASIN" in, for the storefront.
 * The storefront cannot read real ASINs (RLS), so `hasListingFor` — the public
 * `product_links` signal — stands in: a combination with no listing is
 * unorderable and must behave exactly like a sold-out one.
 */
function storefrontSoldOut(product, specs) {
  return isSoldOut(product, specs, (c, s) => listingKnownFor(product.id, c, s))
}

/**
 * Creator-facing selection page
 * ──────────────────────────────
 * Header → category rail → filtered grid → cart preview → code.
 *
 * The selection is a list of variant lines, not a map of products: the same
 * piece can be taken in two colours and both count. Everything that used to be
 * keyed by product id is now keyed by line, so the handlers below take a line
 * key wherever they act on a specific combination.
 */
export default function SelectionPage({ paidOnly = false } = {}) {
  const { toasts, showToast } = useToast()
  /* ── 目录：索引全量 + 内容分页 ──
 *
 * 1200 件商品时不再一次拉全量：索引（轻列）用来算计数/筛选/排序，卡片内容
 * 只取当前这一页（60 件整行）。品牌过滤同时下推到查询（见 loadCatalogueIndex）。
 */
const { brands: brandList, nameOf: brandName, status: brandStatus } = useBrands()
/* 左侧栏筛选：颜色 / 尺码，多选为 AND（Match all）。 */

const [sidebarOpen, setSidebarOpen] = useState({})
  const toggleSection = (key) =>
    setSidebarOpen((current) => ({ ...current, [key]: !current[key] }))

  const [colourFilter, setColourFilter] = useState([])
  /* 颜色一次只放 12 个，Show more 每次再放 12 个（跟参考站一致）。 */
  const [colourShown, setColourShown] = useState(12)
  const [sizeShown, setSizeShown] = useState(12)
  /* 悬停时即时显示颜色名（原生 title 要等 1 秒，参考站是立刻显示）。 */
  const [hoverColour, setHoverColour] = useState('')
const [sizeFilter, setSizeFilter] = useState([])
  /* 秒杀视图专用：按折后价区间筛选（留空 = 不限）。 */
  const [priceMin, setPriceMin] = useState('')
  const [priceMax, setPriceMax] = useState('')

/* 颜色/尺码是全库维度：改动时回到 All products，
 * 否则困在某个分类里点尺码会像"没反应"。 */
const toggleInList = (setter) => (value) => {
  setter((current) =>
    current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
  )
  if (activeCategory !== 'All') handleViewChange('All')
}

const [brandIds, setBrandIds] = useState(
  () => parseBrandParam(typeof window === 'undefined' ? '' : window.location.search).ids,
)

/* 点品牌 tab：原地过滤 + 同步 URL（可分享、刷新不丢）。 */
const selectBrand = useCallback((next) => {
  const ids = Array.isArray(next) ? next.filter(Boolean) : []
  setBrandIds(ids)
  if (typeof window === 'undefined') return

  /* 从全品牌页点进品牌 → 带 from=all（这一趟可返回）；BD 直接发的链接不带。
   * 用 URL 对象重建查询串：旧实现往字符串末尾拼 &from=all，来回切换会叠加。 */
  const currentIds = parseBrandParam(window.location.search).ids
  /* 站内任何一次品牌选择都标记 from=all，保证单品牌页一定有 Other Brands 返回入口。 */
  const enterFromAll = ids.length > 0

  const url = new URL(withBrandParam(window.location.href, ids), window.location.origin)
  url.searchParams.delete('from')
  if (enterFromAll) url.searchParams.set('from', 'all')

  window.history.replaceState(null, '', url.pathname + url.search)

    /* 范围可能从「有品牌」变成「无品牌」（点 Other Brands）：通知入口分流切回 Home */
    window.dispatchEvent(new CustomEvent('sdm:brandscope'))
}, [])

  /* 品牌页签：全品牌视图 = 进入该品牌；多品牌视图 = 只在范围内筛选。 */
  const handleBrandTab = useCallback(
    (id) => {
      /* 单品牌视图没有页签可切；多品牌只在范围内筛选；全品牌才进入品牌。 */
      if (brandIds.length === 1) return
      if (brandIds.length > 1) {
        setActiveBrandFilter((current) => (String(current) === String(id) ? null : id))
        return
      }
      selectBrand([id])
    },
    [brandIds, selectBrand],
  )


useEffect(() => {
  const sync = () => setBrandIds(parseBrandParam(window.location.search).ids)
  window.addEventListener('popstate', sync)
  return () => window.removeEventListener('popstate', sync)
}, [])

/* 单品牌 / 多品牌合并链接都是"这批货"，不做品牌区分；只有全品牌页才标品牌。 */
/* 只有"从全品牌页点进来"（URL 带 from=all）才显示返回箭头；
 * BD 直接发的 ?brand=ccb 没有这个参数，就是品牌专场。 */
  /* 链接里带的品牌范围（?brand=a,b）：多品牌时侧栏给一个品牌筛选。 */
  const [linkBrands] = useState(() =>
    parseBrandParam(typeof window === 'undefined' ? '' : window.location.search).ids,
  )

const cameFromAll =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('from') === 'all'

const showBrandBadges = brandIds.length !== 1

/* 每品牌件数上限（brands.max_items）：
 *   全品牌视图 → 不限；单品牌 → 该品牌的值；多品牌 → 各品牌之和（跳过空值）。
 * 只统计"当前品牌范围"内的件数，购物车里别的品牌的件数不占这里的额度。 */
  /* 每个品牌各自的选款上限（brands.max_items）。 */
  const brandLimits = useMemo(() => {
    const map = new Map()
    for (const id of brandIds) {
      const value = brandList.find((brand) => brand.id === id)?.maxItems
      if (Number.isFinite(value) && value > 0) map.set(id, value)
    }
    return map
  }, [brandIds, brandList])

  /* 总上限 = 范围内各品牌上限之和；没设上限的品牌不占额度。 */


const {
  index: products,
  loading: indexLoading,
  error: indexError,
} = useCatalogueIndex(brandIds)
  const catalogueStatus = useCatalogueStatus()

  const categoryOrder = useCategories()
  const categoryGroups = useCategoryGroups()
  const categoryGroupOrder = useCategoryGroupList()
  /* 大促专区的名字（后台可改成 `Black Friday`）。卡片要用它去重：进了这个
   * 专区，挂"同一场活动"的标签是零信息。
   *
   * 这个名字和常规 Tab 的固定名（`Limited Deals`）撞车时退回 `Campaign Deals`
   * —— 见 `campaignTabLabelOf`：设置里那个 key 是拆分前留下的，历史值可能
   * 就是旧的默认名。 */
  const {
    dealsTabLabel,
    holidayLabel: holidayTabLabel,
    bestsellerLimit,
    navTags,
    hiddenCategories,
    hiddenTags,
    hiddenGroups,
  } = useSettings()
  const campaignTabLabel = campaignTabLabelOf(dealsTabLabel)
  /* 节日专区在导航上的名字来自 settings（`holiday_label`），换季时运营自己改。 */
  /* 主题系列命名：
   *   单品牌 → 用该品牌设置的名字（没设就是 Occasion）；
   *   合并页 → 两个品牌名字一样就用那个名字，不一样就用 Occasion，并在侧栏列出各自的名字。 */
  const occasionChoices = useMemo(
    () =>
      brandIds.map((id) => ({
        brandId: id,
        name: brandName(id),
        label: (() => {
          const scoped = String(getRawSettingValue(`brand:${id}:holiday_label`) || '').trim()
          return scoped || HOLIDAY_TAB_DEFAULT_LABEL
        })(),
      })),
    [brandIds.join(','), brandName, holidayTabLabel],
  )

  const occasionDiffer =
    occasionChoices.length > 1 &&
    new Set(occasionChoices.map((item) => item.label.toLowerCase())).size > 1

  const holidayLabel =
    occasionChoices.length === 1
      ? occasionChoices[0].label
      : occasionDiffer
        ? HOLIDAY_TAB_DEFAULT_LABEL
        : occasionChoices[0]?.label || HOLIDAY_TAB_DEFAULT_LABEL
  // Subscribed so the cards re-render when the ASIN map lands
  useAmazonLinks()

  const influencerRef = useMemo(() => getInfluencerRef(), [])
  const influencerName = influencerRef === 'guest' ? '' : influencerRef

  const {
    lines,
    getQty,
    linesFor,
    add,
    increment,
    decrement,
    remove,
    removeAll,
    clearAll,
    renew,
    reconcile,
    expiredOnLoad,
    maxItems,
    atCap,
    totalUnits,
  } = useSelection(null)

  const [detailProduct, setDetailProduct] = useState(null)
  const [cartOpen, setCartOpen] = useState(false)
  /* `styles` / `units` are snapshotted into the modal so the code sheet quotes
   * the counts that produced THAT code, even if the creator keeps shopping. */
  const [codeModal, setCodeModal] = useState({ open: false, code: '', styles: 0, units: 0 })
  const [holdSkeleton, setHoldSkeleton] = useState(false)
  const dataLoading = indexLoading
  const [activeCategory, setActiveCategory] = useState('All')

  /* Which discount band the ⚡ Limited Deals tab is narrowed to. `'all'` is the
   * tab's own default; the four real bands come from DEAL_BUCKETS. */
  /* SALE 的三层选择全部单选（null = 不限）：
   *   saleZone   deals / campaign          两个专区
   *   dealState  active / upcoming         常规秒杀的时间状态
   *   dealBucket 10-20 / 20-30 / …         大促的折扣档位
   * 判定集中在 utils/deal.js 的 matchesSaleFilter（传单元素数组给它）。 */
  const [saleZone, setSaleZone] = useState(null)
  /* ⚡ 常规秒杀的二级视图：全部 / 进行中 / 排期中。时间由导入时的 sale_* 决定，
   * 到了开始时间，`dealPhase` 自动把它算进 Active。 */
  const [dealState, setDealState] = useState(null)
  const [dealBucket, setDealBucket] = useState(null)
  /* 这一屏的"现在"：一个 timer 服务整屏，只有常规秒杀才会跳（见下面的 effect）。 */
  const [dealNow, setDealNow] = useState(() => Date.now())
  /* Onboarding guide. `open` is the only state: whether it *should* open first
   * is decided once, below, from localStorage + whether the grid has data. */
  const [guideOpen, setGuideOpen] = useState(false)
  /* 点 logo 也算"视图变了"：已经在 All 时状态不变，但手机上的抽屉仍要收起，
   * 所以用一个自增信号通知导航层。 */
  const [homeTick, setHomeTick] = useState(0)
  const [query, setQuery] = useState('')
  /* How many cards are on screen. Reset to one batch whenever the filter
   * changes — otherwise going Tops → All would keep the deeper limit and the
   * page would jump from 3 cards to 139. */
  /* 列数跟着窗口走，一页件数 = 24 向上取整到列数的倍数（见 utils/grid.js）：
   * 2 列 24、3 列 24、4 列 24、5 列 25、6 列 24 —— 每页都是整行，不会留半行。 */
  const gridCols = useGridColumns()
  const pageSize = pageSizeFor(gridCols)
  const [limit, setLimit] = useState(pageSize)

  /* The old code waited a flat 450 ms before it would even show the skeleton,
   * then let the fetch decide — so a fast connection stared at nothing and a
   * slow one got no head start. Now the skeleton is on screen from the first
   * frame (it is CSS, it costs nothing), and once the data lands it stays for
   * another 250 ms so it cannot flash for one frame on a warm start. */
  useEffect(() => {
    if (dataLoading) {
      setHoldSkeleton(true)
      return
    }
    if (!holdSkeleton) return
    const timer = setTimeout(() => setHoldSkeleton(false), 250)
    return () => clearTimeout(timer)
  }, [dataLoading, holdSkeleton])

  /* An aged-out draft is discarded silently by `useSelection` — without this it
   * looks like the site ate her cart. Fired once, only when there was actually
   * something to lose (see `expiredOnLoad`). */
  const expiryNoticeShown = useRef(false)
  useEffect(() => {
    if (!expiredOnLoad || expiryNoticeShown.current) return
    expiryNoticeShown.current = true
    showToast('Your previous selection has expired. Starting a fresh one!', 'default', 4500)
  }, [expiredOnLoad, showToast])

  const loading = dataLoading || holdSkeleton || indexLoading

  /* 前台要整行目录：详情弹层按颜色换图靠 `variant_images`，而它只在"全量"
   * 目录里才有。如果这一页是从后台切过来的（后台拉的是轻列表），这里补一次
   * 全量 —— 否则每个颜色都只会显示主图。 */
  useEffect(() => {
    if (!isCatalogueLight()) return
    loadProducts({ silent: true, light: false }).catch(() => {})
  }, [])

  /* Auto-open once, and only when there is something to look at.
   *
   * The 500 ms delay is not decoration: the guide is a modal, so opening it on
   * the same frame the first cards paint would cover the very grid it is
   * describing. Half a second is enough for the grid to land and short enough
   * that nobody has started tapping yet.
   *
   * `shouldAutoOpen` also refuses on an error screen — that page is a retry
   * button, and a modal over it reads as "the site is broken AND chatty". */
  const guideChecked = useRef(false)
  useEffect(() => {
    if (guideChecked.current || loading) return
    if (!shouldAutoOpen({
      loading,
      failed: catalogueStatus === 'error',
      seen: hasSeenGuide(),
    })) {
      guideChecked.current = true
      return
    }

    const timer = setTimeout(() => {
      /* Re-read: another tab may have closed it while we waited. */
      if (hasSeenGuide()) return
      guideChecked.current = true
      setGuideOpen(true)
    }, 500)
    return () => clearTimeout(timer)
  }, [loading, catalogueStatus])

  /* Every close path (Skip / Got it / ✕ / overlay / Esc) lands here, and the
   * "seen" flag is written here — never on open. Somebody who refreshes halfway
   * through has not seen it. */
  const closeGuide = useCallback(() => {
    markGuideSeen()
    setGuideOpen(false)
  }, [])

  /**
   * Hidden products are off the storefront entirely: no card, no category
   * count, no cart line, and they never enter a new code. They stay in the
   * catalogue, so codes already generated still decode with a name and image.
   *
   * This is a POLICY, not an accident: `hidden` is what keeps a draft off the
   * page. Batch import creates new 货号 as hidden by default precisely so a
   * half-prepared style cannot be ordered before its photos and ASINs are in.
   * `storefrontOrder` still knows how to sink hidden rows to the bottom, so
   * flipping this flag is all it takes to publish them — but flipping it also
   * publishes every draft on the next deploy.
   */
  const SHOW_HIDDEN_PRODUCTS = false

  /* 秒杀档期：一个货号可以有多条时间窗，这里只把"此刻生效的那一档"铺到
   * 商品的 sale* 字段上 —— 下游（筛选 / 折扣 / 倒计时 / 排序）完全不用改。 */
  const dealSlots = useDealSlots()
  const productsWithSlots = useMemo(
    () => applyDealSlots(products, dealSlots, dealNow),
    [products, dealSlots, dealNow],
  )

  /* 品牌过滤放在最前面：分类计数、SALE 计数、搜索、Load more 全部基于
   * 当前品牌集合，才不会出现"A 品牌的链接里混进 B 品牌的秒杀"。 */
  const brandScopedProducts = useMemo(
    () => filterByBrand(productsWithSlots, brandIds),
    [productsWithSlots, brandIds.join(',')],
  )

  const paidFreeIds = useMemo(
    () =>
      new Set(
        (brandScopedProducts || [])
          .filter((product) => product.freeOnly)
          .map((product) => String(product.id)),
      ),
    [brandScopedProducts],
  )

  const catalogue = useMemo(() => {
    const base = SHOW_HIDDEN_PRODUCTS
      ? brandScopedProducts.slice()
      : brandScopedProducts.filter((p) => !p.hidden)
    /* ?paid=1：付费红人链接不展示「仅免费合作」的商品。 */
    return paidOnly ? base.filter((p) => p.freeOnly !== true) : base
  }, [brandScopedProducts, paidOnly])


  /* 付费链接：购物车里已有的「仅免费」商品也要移除，避免生成到付费码里。 */
  useEffect(() => {
    if (!paidOnly || !paidFreeIds.size || !lines.length) return
    const gone = lines.filter((line) => paidFreeIds.has(String(line.productId)))
    for (const line of gone) remove(line.key)
  }, [paidOnly, paidFreeIds, lines, remove])

  /* 品牌范围由 URL 决定；activeBrandFilter 只是"在这个范围里看哪个品牌"。
   * 只影响商品与数量，不改 URL、顶部 logo、分类导航或页面类型。 */
  const [activeBrandFilter, setActiveBrandFilter] = useState(null)

  /* 设置 / 分类分组都按品牌隔离：单品牌用该品牌的那份，
   * 这样前台分组顺序与后台设置完全一致；多品牌/全品牌回全局。 */
  useEffect(() => {
    const only = brandIds.length === 1 ? brandIds[0] : ''
    setSettingsBrand(only)
    setCategoryBrand(only)
    setLinkBrand(only)
  }, [brandIds.join(',')])
  useEffect(() => {
    setActiveBrandFilter(null)
  }, [brandIds.join(",")])

  /* 按品牌预建索引：切品牌时直接取该品牌的数组，不再对全部商品逐个 filter。 */
  const catalogueByBrand = useMemo(() => {
    const map = new Map()
    for (const product of catalogue) {
      const id = String(product.brandId || '')
      if (!map.has(id)) map.set(id, [])
      map.get(id).push(product)
    }
    return map
  }, [catalogue])

  const visibleCatalogue = useMemo(
    () =>
      activeBrandFilter
        ? catalogueByBrand.get(String(activeBrandFilter)) || []
        : catalogue,
    [catalogueByBrand, activeBrandFilter, catalogue],
  )

  /* ⚡ / 🔥 两个秒杀专区 —— 同一批 `sale_*` 数据的两个切片，不是两张表。
   *
   * 切片跟着商品走：导入/批量开秒杀时运营选的归属写进 `is_campaign`
   * （13-campaign.sql）。没跑迁移的库全读成 false，于是全部落进常规 Tab ——
   * 正好等于拆分之前的行为。
   *
   * `filterDeals` 只留下进行中 + 排期中（结束的已经是普通商品了）。计数驱动
   * chip：为 0 的那个 Tab 直接不出现，所以非大促期间不会有半个空专区挂着。 */
  const dealPool = useMemo(() => filterDeals(catalogue), [catalogue])
  const isDeals = activeCategory === DEALS_TAB
  const isCampaign = activeCategory === CAMPAIGN_TAB
  const inDealsView = isDeals || isCampaign

  const regularPool = useMemo(
    () => dealPool.filter((product) => !isCampaignDeal(product, campaignTabLabel)),
    [dealPool, campaignTabLabel],
  )
  const campaignPool = useMemo(
    () => dealPool.filter((product) => isCampaignDeal(product, campaignTabLabel)),
    [dealPool, campaignTabLabel],
  )

  /**
   * Align a restored selection with the catalogue.
   * This is what removes a colour the admin deleted while the tab was open —
   * without it the cart keeps offering a variant that no longer exists.
   */
  useEffect(() => {
    reconcile(products)
  }, [products, reconcile])

  /* ── 标签视图（New / Bestseller / Holiday Picks）──
   *
   * 一次遍历建索引，之后切视图只做 Set.has —— 搜索框每敲一个字都不会重新切词。
   * `catalogue` 每次刷新都是新数组（realtime / 后台编辑 / 首载），所以后台改完
   * 标签后索引自然失效重算，不需要手动 invalidate。 */
  const tagIndex = useMemo(() => buildTagIndex(catalogue), [catalogue])

  /* 导航上的数字按**整本目录**算（含隐藏商品）：运营刚打完标签、还没点"显示"
   * 的时候，入口也应该出现 —— 否则她会以为标签没存进去。筛选与网格仍然只看
   * 已发布的商品（`tagIndex` 用的是 `catalogue`）。 */
  const navTagIndex = useMemo(() => buildTagIndex(brandScopedProducts), [brandScopedProducts])
  const tagCounts = useMemo(
    () => ({
      [TAG_VIEW.NEW]: tagViewCount(navTagIndex, TAG_VIEW.NEW),
      [TAG_VIEW.BESTSELLER]: tagViewCount(navTagIndex, TAG_VIEW.BESTSELLER),
      [TAG_VIEW.HOLIDAY]: tagViewCount(navTagIndex, TAG_VIEW.HOLIDAY),
    }),
    [navTagIndex],
  )

  /* ── categories derived from the live catalogue ── */
  const categoryScopeCounts = useMemo(() => {
    const counts = {}
    catalogue.forEach((p) => {
      /* 多分类：一件商品在每个归属分类里各算一次（用 Set 防止同一分类重复）。 */
      const names =
        Array.isArray(p.categories) && p.categories.length
          ? p.categories
          : [p.category || UNCATEGORISED]
      for (const name of new Set(names)) counts[name] = (counts[name] || 0) + 1
    })
    return counts
  }, [catalogue])

  /* 展示用计数：在 Brand Scope 之上再叠 Active Brand Filter（以及其它既有筛选）。
   * 分类入口本身仍按 Scope 生成，数量随筛选变化。 */
  const categoryCounts = useMemo(() => {
    const counts = {}
    visibleCatalogue.forEach((p) => {
      const names =
        Array.isArray(p.categories) && p.categories.length
          ? p.categories
          : [p.category || UNCATEGORISED]
      for (const name of new Set(names)) counts[name] = (counts[name] || 0) + 1
    })
    return counts
  }, [visibleCatalogue])

  /* 后台勾掉「前台显示」的分类：从侧栏与导航里一并剔除。 */
  const hiddenCategorySet = useMemo(
    () => new Set((hiddenCategories || []).map((name) => String(name))),
    [hiddenCategories],
  )

  /* 自定义标签入口：只保留当前品牌下真的有商品的。 */
  const navTagEntries = useMemo(() => {
    const list = Array.isArray(navTags) ? navTags.filter((item) => item.show !== false) : []
    if (!list.length) return []
    const tokensOf = (product) =>
      String(product?.tag || '')
        .split(/[,，、|]/)
        .map((word) => word.trim().toLowerCase())
        .filter(Boolean)
    return list
      .map((item) => {
        const want = item.name.toLowerCase()
        return {
          name: item.name,
          count: catalogue.filter((product) => tokensOf(product).includes(want)).length,
        }
      })
      .filter((item) => item.count > 0)
  }, [navTags, catalogue])

  const categoryList = useMemo(() => {
    // Follow the managed category order so the rail never reshuffles when
    // products are added, and picks up renames immediately. Categories the
    // admin has never listed go before the Uncategorised bucket.
    const rank = (name) => {
      const i = categoryOrder.indexOf(name)
      if (i !== -1) return i
      return name === UNCATEGORISED ? 999 : 500
    }
    /* 只列出**真的有商品**的分类：某分类在后台存在、但商品全被删/全隐藏时，
     * 前台不该留一个点进去是空的入口（`categoryCounts` 已经按可见目录算过，
     * 这里再挡一道 0，防御将来有人改了上面那段）。 */
    return Object.keys(categoryCounts)
      .filter((name) => (categoryScopeCounts[name] || 0) > 0)
      .filter((name) => !hiddenCategorySet.has(name))
      .sort((a, b) => rank(a) - rank(b))
  }, [categoryScopeCounts, categoryOrder, hiddenCategorySet])

  /* 顶部导航的分类清单：**永远完整**，不随当前分组 / 分类收窄，
   * 否则点进一个分组后其他分组入口会消失。侧栏才是按分组收窄的那个。 */
  const navCategoryList = categoryList

  /* 侧栏：点进某个分组（如 TRENDING / TOPS）后，只列这个分组下的分类，
   * 否则会出现"看的是 Trending，侧栏却在列 Pullover/Cardigans"的错位。 */
  const sidebarCategoryList = useMemo(() => {
    if (typeof activeCategory !== 'string' || !activeCategory.startsWith('group:')) return categoryList
    const group = activeCategory.slice('group:'.length)
    return categoryList.filter((name) => String(categoryGroups?.[name] || '') === group)
  }, [categoryList, activeCategory, categoryGroups])

  /* 侧栏两级：先分组、后分类。分组顺序取后台设置里的 categoryGroupOrder。 */
  const [filtersOpen, setFiltersOpen] = useState(false)
  /* 手机端视图：两列网格 / 单列大图（参考站的右侧图标）。 */
  const [viewMode, setViewMode] = useState('grid')

  const [openGroups, setOpenGroups] = useState({})
  const sidebarGroups = useMemo(() => {
    const order = Array.isArray(categoryGroupOrder) ? categoryGroupOrder : []
    const map = categoryGroups || {}
    const byGroup = new Map()
    for (const name of sidebarCategoryList) {
      const count = categoryCounts?.[name] || 0
      if (!count) continue
      const title = map[name] || "Other"
      if (!byGroup.has(title)) byGroup.set(title, { title, total: 0, items: [] })
      const entry = byGroup.get(title)
      entry.total += count
      entry.items.push({ name, count })
    }
    const list = [...byGroup.values()]
    list.sort((a, b) => {
      const ia = order.indexOf(a.title)
      const ib = order.indexOf(b.title)
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
    })
    return list
  }, [sidebarCategoryList, categoryGroups, categoryGroupOrder, categoryCounts])

  /** 所有入口都是单选：换视图 = 换 activeCategory。 */
  const handleViewChange = (value) => {
    setActiveCategory(value)
    /* 换分类/分组 = 换货盘：旧的筛选条件不再有意义，一并清掉。 */
    setColourFilter([])
    setSizeFilter([])
    setPriceMin('')
    setPriceMax('')
    setColourShown(12)
    setSizeShown(12)
    /* 进 SALE 时把专区收敛到点击的那一个，否则"两个专区都给"会让
     * Limited Deals 和大促混在同一屏里。 */
    if (value === DEALS_TAB) setSaleZone('deals')
    else if (value === CAMPAIGN_TAB) setSaleZone('campaign')
  }

  /* The search box stays fully responsive while the grid catches up.
   *
   * Typing used to re-filter 273 products and re-render 24 cards on every
   * keystroke, synchronously, on the same thread that has to echo the character
   * into the input. `useDeferredValue` lets React paint the input first and
   * re-run the filter at lower priority. On a slow phone that is the difference
   * between the box keeping up with the thumb and it lagging a character behind.
   *
   * The *deferred* value drives the list, the live one drives the input — so
   * what she typed is always what she sees in the field. */
  const deferredQuery = useDeferredValue(query)

  /* ── 首页推荐位（Featured for You）──
   * 24 件，纯前端采样（见 utils/featured.js）：**整库洗牌取前 24 件**，不按
   * 分类保底 —— 分类加权会让推荐位在几次 Shuffle 之后变得可预测。**只读目录**，
   * 不碰 `sort_order`，所以下方网格的顺序仍然完全由后台拖拽决定。
   *
   * 只在 All + 没搜索 + 不在秒杀专区时出现：搜索时她要的是结果，不是又一次
   * 随机；专区里已经按紧迫度 / 折扣排好了，再叠一层推荐会互相打架。
   *
   * 种子在挂载时取一次，之后只有「Shuffle」按钮会换：同一次访问里滚动、加购、
   * 改数量都不会让推荐位重洗 —— 那些操作每变一次就重排一次卡片，等于让她
   * 找不到刚看到的那件。换种子是纯本地状态更新，不触发任何请求。 */
  const [featuredSeed, setFeaturedSeed] = useState(() => Math.floor(Math.random() * 0x7fffffff))
  /* 滑块数量：记在 localStorage，下次打开还是她上次的偏好。 */
  const [featuredSize, setFeaturedSize] = useState(() => {
    try {
      return clampFeaturedSize(localStorage.getItem('sdm-featured-size'))
    } catch {
      return FEATURED_SIZE_DEFAULT
    }
  })
  /* 滑块调的是"下一次 Shuffle 用多少件"，不立刻换货；点 Shuffle 才应用。 */
  const [featuredAppliedSize, setFeaturedAppliedSize] = useState(featuredSize)

  const changeFeaturedSize = (value) => {
    const next = clampFeaturedSize(value)
    setFeaturedSize(next)
    try {
      localStorage.setItem('sdm-featured-size', String(next))
    } catch {
      /* 隐私模式：不记住，但本次仍然生效 */
    }
  }
  /* 顶栏不再显示"筛选胶囊"：选中状态由菜单里的勾选框表达，
   * 手机上由抽屉底部的"清空筛选"兜底。 */

  const isFeaturedView = activeCategory === FEATURED_VIEW
  /* 推荐位只在自己的 INSPO 视图里出现：All products 就是纯货架，不再插随机块。 */
  const showFeatured = isFeaturedView && !deferredQuery.trim() && !inDealsView
  const featured = useMemo(
    () => (showFeatured ? pickFeatured(catalogue, { size: featuredAppliedSize, random: mulberry32(featuredSeed) }) : []),
    [showFeatured, catalogue, featuredSeed, featuredAppliedSize],
  )
  /* INSPO 推荐位单独取整行：索引里没有图片，卡片要用完整数据。 */
  const featuredIds = useMemo(() => featured.map((product) => product.id), [featured])
  const { rows: featuredRows } = useProductRows(featuredIds)

    const shuffleFeatured = useCallback(() => {
    setFeaturedAppliedSize(featuredSize)
    setFeaturedSeed((prev) => nextSeed(prev))
  }, [featuredSize])

  /* 常规秒杀按时间分成两档：进行中 / 排期中。同一份 `sale_start` / `sale_end`，
   * 只是读的时刻不同 —— 所以导入时不用选状态，时间到了自己会从 Upcoming 挪进
   * Active（`dealPhase` 就是前台卡片判断 Live/Scheduled 用的那个函数）。 */
  /* 专区单选：null = 两个都给（进入 SALE 时由点击的专区决定）。 */
  const saleZonePool = useMemo(
    () =>
      dealPool.filter((product) =>
        matchesSaleFilter(product, {
          zones: saleZone ? [saleZone] : [],
          campaign: campaignTabLabel,
          now: dealNow,
        }),
      ),
    [dealPool, saleZone, campaignTabLabel, dealNow],
  )

  /* 常规秒杀按时间分成两档：进行中 / 排期中。时间由导入时的 `sale_*` 决定，
   * 到了开始时间自己从 Upcoming 挪进 Active（`dealPhase` 就是卡片判断用的那个）。 */
  const regularLive = useMemo(
    () => regularPool.filter((product) => dealPhase(product, dealNow) === 'live'),
    [regularPool, dealNow],
  )
  const regularUpcoming = useMemo(
    () => regularPool.filter((product) => dealPhase(product, dealNow) === 'scheduled'),
    [regularPool, dealNow],
  )
  const dealStateCounts = useMemo(
    () => ({
      all: regularPool.length,
      active: regularLive.length,
      upcoming: regularUpcoming.length,
    }),
    [regularPool, regularLive, regularUpcoming],
  )

  /* Filter once, page after — the slice is always the last step, so "load more"
   * keeps counting inside the current category + search, never the whole
   * catalogue. See utils/catalogue.js. */
  /* The deals tabs search their own pool first, then (campaign only) narrow to a
   * band. Split into two steps so the band chips count the SAME set the grid is
   * showing: counting the whole pool would promise cards that a live search
   * filters away, and that reads as a broken chip. */
  const dealSearch = useMemo(
    () =>
      inDealsView
        ? filterCatalogue(saleZonePool, {
            category: 'All',
            query: deferredQuery,
            uncategorised: UNCATEGORISED,
          })
        : [],
    [saleZonePool, inDealsView, deferredQuery],
  )

  /* `all` is the number of deals in this view, not the sum of the bands — the
   * difference is exactly the deals under 10% (or with no price to compute one),
   * which by decision live only in All. Showing the numbers makes that legible
   * instead of looking like a bug. */
  const dealBucketCounts = useMemo(
    () =>
      inDealsView
        ? bucketCountsOf(dealSearch.filter((product) => isCampaignDeal(product, campaignTabLabel)))
        : null,
    [inDealsView, dealSearch, campaignTabLabel],
  )

  const filtered = useMemo(() => {
    if (inDealsView) {
      /* 状态（常规）和档位（大促）叠在专区之上；空数组 = 不限。 */
      return dealSearch.filter((product) =>
        matchesSaleFilter(product, {
          states: dealState && dealState !== 'all' ? [dealState] : [],
          buckets: dealBucket && dealBucket !== 'all' ? [dealBucket] : [],
          campaign: campaignTabLabel,
          now: dealNow,
        }),
      )
    }


    /* 自定义标签视图（后台 nav_tags）：按 product.tag 分词匹配。 */
    if (typeof activeCategory === 'string' && activeCategory.startsWith('tag:')) {
      const want = activeCategory.slice('tag:'.length).trim().toLowerCase()
      const hasTag = (product) =>
        String(product?.tag || '')
          .split(/[,，、|]/)
          .map((word) => word.trim().toLowerCase())
          .includes(want)
      return filterCatalogue(visibleCatalogue, {
        category: 'All',
        query: deferredQuery,
        uncategorised: UNCATEGORISED,
      }).filter(hasTag)
    }

    /* 分组视图（点导航上的 TOPS / BOTTOMS / …）：该分组下所有分类的商品。 */
    if (typeof activeCategory === 'string' && activeCategory.startsWith('group:')) {
      const title = activeCategory.slice('group:'.length)
      const members = new Set(
        Object.entries(categoryGroups || {})
          .filter(([, group]) => String(group) === title)
          .map(([name]) => name),
      )
      return filterCatalogue(visibleCatalogue, {
        category: 'All',
        query: deferredQuery,
        uncategorised: UNCATEGORISED,
      }).filter((product) => {
        /* 分组是商品的一级归属；未分组的老商品回退到分类映射。 */
        const own = String(product.groupName || '').trim()
        if (own) return own === title
        const names = Array.isArray(product.categories) ? product.categories : [product.category]
        return names.some((name) => members.has(String(name)))
      })
    }

    /* New / Bestseller / Holiday Picks：纯前端标签过滤，不发请求。 */
    if (isTagView(activeCategory)) {
      return filterCatalogue(tagViewProducts(visibleCatalogue, activeCategory, tagIndex), {
        category: 'All',
        query: deferredQuery,
        uncategorised: UNCATEGORISED,
      })
    }

    return filterCatalogue(visibleCatalogue, {
      category: activeCategory,
      query: deferredQuery,
      uncategorised: UNCATEGORISED,
    })
  }, [
    visibleCatalogue,
    tagIndex,
    dealSearch,
    inDealsView,
    dealState,
    dealBucket,
    campaignTabLabel,
    dealNow,
    activeCategory,
    deferredQuery,
  ])

  /* Badge first, THEN page. The order of those two steps is the whole feature:
 * slicing first would only shuffle the 24 cards already on screen, so a badged
 * style sitting at sort_order 191 would stay invisible until eight "Load more"
 * clicks — priority that nobody ever sees is not priority. Measured: three of
 * the 7 badged styles are at rank 191/194/196.
 *
 * Inside each group the order is whatever came out of the filter — i.e. the
 * admin's `sort_order` — so pinning something to the top of the storefront
 * never reshuffles the rest. See `storefrontOrder` in utils/catalogue.js:
 * badged → plain → Coming Soon → hidden, all four stable.
 *
 * Coming Soon sits third on purpose. It used to sit with the badged styles, and
 * ops reported what that looked like: a first screen of styles nobody can order
 * reads as "this shop has no stock", and the creator leaves before scrolling.
 * The first batch is now all shoppable, and a teaser is still published — it
 * shows up as you scroll, which is what a preview is for. */
const ordered = useMemo(() => {
  /* 颜色 / 尺码：和分类、搜索是叠加关系。放在这里而不是新开 memo，
   * 是为了避免引用顺序问题（这两个状态在本组件顶部就已定义）。 */
  const bySpec =
    colourFilter.length || sizeFilter.length
      ? filtered.filter((product) => {
          const hasAll = (key, wanted) => {
            if (!wanted.length) return true
            const values = product.specs?.[key]
            const list = Array.isArray(values) ? values.map((value) => String(value)) : []
            return wanted.every((value) => list.includes(value))
          }
          return hasAll('Colour', colourFilter) && hasAll('Size', sizeFilter)
        })
      : filtered

  /* 折后价区间：只在有价格的秒杀视图下生效。 */
  const byPrice =
    priceMin || priceMax
      ? bySpec.filter((product) => {
          const value = Number(product.salePrice)
          if (!Number.isFinite(value)) return false
          const min = priceMin ? Number(priceMin) : -Infinity
          const max = priceMax ? Number(priceMax) : Infinity
          return value >= min && value <= max
        })
      : bySpec

  /* BEST SELLER：只要前 N 件（后台可配，默认 20），按现有排序取头部。 */
  const capBestseller = (list) =>
    activeCategory === TAG_VIEW.BESTSELLER
      ? list.slice(0, Math.max(1, Number(bestsellerLimit) || 20))
      : list

  return isCampaign
    ? /* 🔥 大促：折扣从高到低，时间在这里没有意义。 */
      capBestseller(campaignOrder(byPrice))
    : isDeals
      ? /* ⚡ 常规：紧迫度（进行中 → 排期中），和拆分之前一致。 */
        capBestseller(dealsOrder(byPrice))
      : /* 分类视图：先应用"分类内置顶"，其余保持原顺序。 */
        capBestseller(applyCategoryPins(storefrontOrder(byPrice), activeCategory))
}, [filtered, isCampaign, isDeals, activeCategory, colourFilter, sizeFilter, priceMin, priceMax])

/* 这一屏要显示的 id（筛选 + 排序 + 切片都在索引上算好）。 */
const pageIds = useMemo(
  () => ordered.slice(0, limit).map((product) => product.id),
  [ordered, limit],
)

/* 只把这一页补成整行（含 variant_images）：卡片换图的体验不变。 */
const { rows: pageRows, loading: rowsLoading } = useProductRows(pageIds)
const visibleProducts = pageRows

  const more = hasMore(limit, ordered.length, pageSize)

  /* 常规秒杀卡片的倒计时：一个 timer 服务整屏，间隔由"最快结束/开始的那件"
   * 决定（一小时内每秒跳、之外半分钟一次）。只有这一屏才转 —— 别的面不传
   * `now`，卡片就不会因为时间流逝而重渲染。 */
  useEffect(() => {
    if (!isDeals) return undefined
    let timer = 0
    const tick = () => {
      const at = Date.now()
      setDealNow(at)
      timer = setTimeout(tick, cardTickDelay(soonestDealMs(regularPool, at)))
    }
    timer = setTimeout(tick, cardTickDelay(soonestDealMs(regularPool, Date.now())))
    return () => clearTimeout(timer)
  }, [isDeals, regularPool])

  /* A new filter means a new result set: start from one batch again, and take
   * her back to the top if she had scrolled deep into the previous one. */
  useEffect(() => {
    setLimit(pageSize)
    if (typeof window !== 'undefined' && window.scrollY > 300) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [activeCategory, query, dealState, dealBucket, saleZone, pageSize])

  const byId = useMemo(
    () => new Map(catalogue.map((product) => [String(product.id), product])),
    [catalogue],
  )

  /* ── cart lines for the preview drawer ──
   * 索引只有 id/名称/价格这类轻字段，**没有图片**；缩略图必须用完整行数据。 */
  const cartProductIds = useMemo(() => lines.map((line) => line.productId), [lines])
  const { rows: cartRows, loading: cartRowsLoading } = useProductRows(cartProductIds)

  /* 打开购物车时校验：商品被删除的行自动移除并提示（跨品牌购物车也要清）。 */
  useEffect(() => {
    if (!cartOpen || cartRowsLoading || !lines.length) return
    const known = new Set((cartRows || []).map((row) => String(row.id)))
    const gone = lines.filter((line) => !known.has(String(line.productId)))
    if (!gone.length) return
    for (const line of gone) remove(line.key)
    showToast?.(`${gone.length} item(s) are no longer available and were removed from your selection`, "default", 4000)
  }, [cartOpen, cartRowsLoading, cartRows, lines, remove, showToast])

  const cartRowById = useMemo(
    () => new Map((cartRows || []).map((row) => [String(row.id), row])),
    [cartRows],
  )

  const cartItems = useMemo(
    () =>
      lines
        .map((line) => ({
          key: line.key,
          qty: line.qty,
          specs: line.specs,
          product: cartRowById.get(String(line.productId)) || byId.get(String(line.productId)),
        }))
        .filter((item) => item.product),
    [lines, cartRowById, byId],
  )

  const unitsOfBrand = useCallback(
    (brandId) =>
      cartItems.reduce(
        (sum, item) => sum + (String(item.product?.brandId) === String(brandId) ? item.qty : 0),
        0,
      ),
    [cartItems],
  )

  /* 会超过**该商品所属品牌**的上限吗？只影响本地提示，不写状态。 */
  const wouldExceedBrandLimit = useCallback(
    (product, qty = 1) => {
      const limit = brandLimits.get(String(product?.brandId))
      if (!limit) return false
      return unitsOfBrand(product.brandId) + qty > limit
    },
    [brandLimits, unitsOfBrand],
  )

  const brandLimitMessage = (product) => {
    const limit = brandLimits.get(String(product?.brandId))
    const name = brandList.find((brand) => brand.id === product?.brandId)?.name || "This brand"
    return `${name} has reached its limit of ${limit} items — please choose another brand.`
  }

  /**
   * Counts come from the visible cart, not from the raw line list. A style
   * hidden after the creator picked it must not be counted but invisible.
   */
  /* 颜色 / 尺码：specs 里必须包含全部选中项（Match all）。 */
const specFiltered = useMemo(() => {
  if (!colourFilter.length && !sizeFilter.length) return filtered
  const hasAll = (product, key, wanted) => {
    if (!wanted.length) return true
    const values = product.specs?.[key]
    const list = Array.isArray(values) ? values.map((value) => String(value)) : []
    return wanted.every((value) => list.includes(value))
  }
  return filtered.filter(
    (product) => hasAll(product, 'Colour', colourFilter) && hasAll(product, 'Size', sizeFilter),
  )
}, [filtered, colourFilter, sizeFilter])

const colourOptions = useMemo(() => {
  const seen = new Map()
  for (const product of filtered) {
    const values = product.specs?.Colour
    const images = product.variantImages?.Colour || product.variantImages?.Color || {}
    if (!Array.isArray(values)) continue
    for (const value of values) {
      const key = String(value)
      if (!seen.has(key)) seen.set(key, { name: key, count: 0, image: images[key] || '' })
      seen.get(key).count += 1
    }
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}, [filtered])

/* 2XL/3XL 是同一档的另一种写法：先归一，再排序，避免 XXL 排在 3XL 后面。 */
const normaliseSize = (value) => {
  const raw = String(value || '').trim()
  const key = raw.toUpperCase()
  if (key === '2XL' || key === 'XXL') return 'XXL'
  if (key === '3XL' || key === 'XXXL') return 'XXXL'
  if (key === 'ONE SIZE' || key === 'FREE-SIZE' || key === 'FREE SIZE') return 'Free-size'
  return raw
}
const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'Free-size']
const sizeOptions = useMemo(() => {
  const counts = new Map()
  for (const product of filtered) {
    const values = product.specs?.Size
    if (!Array.isArray(values)) continue
    for (const value of values) {
      const key = normaliseSize(value)
      counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  return [...counts.entries()].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a[0])
    const ib = SIZE_ORDER.indexOf(b[0])
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
    /* 数字码（2/4/6/8…）按数值排，不要按字符串排。 */
    const na = Number(a[0])
    const nb = Number(b[0])
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
    return a[0].localeCompare(b[0])
  })
}, [filtered])

const visible = useMemo(() => {
    const styles = new Set(cartItems.map((item) => item.product.id)).size
    const units = cartItems.reduce((sum, item) => sum + item.qty, 0)
    return { styles, variants: cartItems.length, units }
  }, [cartItems])

  const detailLines = detailProduct ? linesFor(detailProduct.id) : []

  /**
   * Heart / action button.
   * Already in the cart → drop every variant of this product.
   * Has variants → open the sheet so colour & size get chosen deliberately.
   * One-size → add straight away.
   */
  const handleToggle = useCallback((product) => {
    if (getQty(product.id) > 0) {
      removeAll(product.id)
      showToast(`Removed ${product.name}`, 'default')
      return
    }

    /* Coming Soon: the heart must never add. For a one-size teaser there is no
     * size step to block later, so the guard has to be here as well as in the
     * sheet — opening the sheet still lets her preview the colours. */
    if (isTeaser(product)) {
      setDetailProduct(product)
      return
    }

    if (Object.keys(product.specs || {}).length > 0) {
      setDetailProduct(product)
      return
    }

    /* 件数上限（`MAX_CART_ITEMS`）：整单加不进去就明说，不静默吞掉这次点击。 */
    if (wouldExceedBrandLimit(product)) {
      showToast(brandLimitMessage(product), 'error', 4000)
      return
    }

    if (atCap) {
      showToast(`Maximum ${maxItems} items allowed per selection.`, 'error', 3500)
      return
    }

    add(product, {})
    showToast(`Added ${product.name}`, 'success')
  }, [add, atCap, getQty, maxItems, removeAll, showToast])

  /** Sheet: add the combination currently in the pickers */
  /* 加购飞入动画：详情按钮广播 sdm:added，这里负责定位与播放 */
  const [fly, setFly] = useState(null)
  useEffect(() => {
    const onAdded = (event) => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      const target = document.querySelector('[data-cart-target]')
      const from = event?.detail?.rect
      if (!target || !from) return
      setFly({ from, to: target.getBoundingClientRect(), image: event?.detail?.image || "" })
    }
    window.addEventListener('sdm:added', onAdded)
    return () => window.removeEventListener('sdm:added', onAdded)
  }, [])

  const handleAddFromDetail = (product, specs) => {
    /* 详情页是加购的主入口，所以拦截也在这里：到上限就只弹提示，不写状态。 */
    if (wouldExceedBrandLimit(product)) {
      showToast(brandLimitMessage(product), 'error', 4000)
      return
    }

    if (atCap) {
      showToast(`Maximum ${maxItems} items allowed per selection.`, 'error', 3500)
      return
    }
    add(product, specs)
    showToast('Added to Your Selection ✓', 'success')
  }

  /** Open the sheet from the cart */
  const handleEditFromCart = (product) => {
    setCartOpen(false)
    setDetailProduct(product)
  }

  /** Build the code */
  const handleGenerate = () => {
    if (!visible.variants) return

    /* A Coming Soon line must be REMOVED, never silently dropped. The creator
     * picked it when it was available; if we just omitted it from the code she
     * would wonder why the order arrived short. Name it, block the button, and
     * let the one-tap banner in the drawer do the cleanup. */
    const teaserItems = cartItems.filter((item) => isTeaser(item.product))
    if (teaserItems.length) {
      showToast(
        `Remove the Coming Soon ${teaserItems.length === 1 ? 'item' : 'items'} before generating`,
        'error',
      )
      return
    }

    /* A sold-out line must not travel into a code. Ops would receive an order
     * nobody can fulfil, and the creator would have no idea which line caused
     * it. The button is disabled in the drawer; this is the belt to that
     * brace. */
    if (cartItems.some((item) => storefrontSoldOut(item.product, item.specs))) {
      showToast('Remove the sold-out items first', 'error')
      return
    }

    // Only lines for products the creator can actually see, and never a teaser
    // (the guard above already returned, this is the belt to that brace).
    const payloadLines = cartItems
      .filter((item) => !isTeaser(item.product))
      .filter((item) => isComplete(item.product, item.specs))
      .map((item) => ({ productId: item.product.id, qty: item.qty, specs: item.specs }))

    const { code, payload } = generateCodeFromLines(influencerRef, payloadLines)

    /* Counts are captured before the cart is emptied — the code sheet quotes
     * them, and they describe the code, not what is left on screen. */
    const summary = { styles: visible.styles, units: visible.units }

    saveRecord({
      code,
      ref: influencerRef,
      styles: summary.styles,
      units: summary.units,
      ts: payload.ts,
    })
    setCartOpen(false)
    setCodeModal({ open: true, code, ...summary })

    /* Keep the selection. Creators routinely generate a code, then spot one more
     * piece — clearing forced a second, separate code and ops had to merge the
     * two. `renew()` restarts the 7-day clock without touching the lines, so the
     * next generate includes everything picked so far. */
    renew()
  }

  /**
   * Drop every line that sold out after it was picked.
   * Bulk on purpose: she is being asked to fix a state she did not create, so
   * it has to be one tap — and the toast says what happened, because the lines
   * disappearing from the cart is otherwise unexplained.
   */
  const handleRemoveSoldOut = () => {
    const gone = cartItems.filter((item) => storefrontSoldOut(item.product, item.specs))
    if (!gone.length) return
    for (const item of gone) remove(item.key)
    showToast(
      `${gone.length} sold-out ${gone.length === 1 ? 'item' : 'items'} removed`,
      'default',
    )
  }

  /**
   * Remove every Coming Soon line — explicit, one tap, never silent.
   * The alternative (dropping them from the code quietly) would leave the cart
   * disagreeing with the code the creator just generated.
   */
  const handleRemoveTeaser = () => {
    const teasers = cartItems.filter((item) => isTeaser(item.product))
    if (!teasers.length) return
    for (const item of teasers) remove(item.key)
    showToast(
      `${teasers.length} Coming Soon ${teasers.length === 1 ? 'item' : 'items'} removed`,
      'default',
    )
  }

  /**
   * Wipe the selection.
   * The code modal is part of the state that has to go: a code generated from
   * a selection that no longer exists is worse than no code at all. The local
   * history (`mako_records_v1`) is deliberately kept — that is the log of codes
   * already sent out, not a draft.
   */
  const handleClearAll = () => {
    clearAll()
    setCodeModal({ open: false, code: '', styles: 0, units: 0 })
    showToast('Selection cleared', 'default')
  }

  /* 侧栏内容抽成变量：PC 固定在左栏，手机放进「Filter & sort」抽屉。 */
  const sidebarFilters = (
    <div className="space-y-1">
      {/* 多品牌链接：先按品牌收敛，再按分类筛 */}
      {/* 秒杀状态：Active now / Upcoming */}
      {(isDeals || isCampaign) && (
        <div className="mt-7">
          <SectionHead
            label="Status"
            open={sidebarOpen.status ?? true}
            onToggle={() => toggleSection('status')}
          />
          {sidebarOpen.status !== false && (
            <nav className="mt-1.5 space-y-0.5 pl-1">
              {[
                { id: 'all', label: 'All deals' },
                { id: 'active', label: 'Active now' },
                { id: 'upcoming', label: 'Upcoming' },
              ].map((option) => {
                const active = (dealState || 'all') === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setDealState(option.id === 'all' ? null : option.id)}
                    className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] ${
                      active ? 'font-medium text-charcoal' : 'text-charcoal/65 hover:text-charcoal'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </nav>
          )}
        </div>
      )}

              {(isDeals || isCampaign) && (
                <div className="mt-7">
                  <SectionHead
                    label="Discount"
                    open={sidebarOpen.discount ?? true}
                    onToggle={() => toggleSection('discount')}
                  />
                  {sidebarOpen.discount && (
                  <nav className="mt-1.5 space-y-0.5 pl-1">
                    <button
                      type="button"
                      onClick={() => onPickDealBucket?.('all')}
                      className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] ${
                        !dealBucket ? 'font-medium text-charcoal' : 'text-charcoal/65 hover:text-charcoal'
                      }`}
                    >
                      <span>All deals</span>
                    </button>
                    {DEAL_BUCKETS.map((bucket) => (
                      <button
                        key={bucket.id}
                        type="button"
                        onClick={() => onPickDealBucket?.(bucket.id)}
                        className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] ${
                          dealBucket === bucket.id
                            ? 'font-medium text-charcoal'
                            : 'text-charcoal/65 hover:text-charcoal'
                        }`}
                      >
                        <span>{bucket.label}</span>
                        <span className="shrink-0 text-[11px] tabular-nums text-charcoal/40">
                          {dealBucketCounts?.[bucket.id] ?? ''}
                        </span>
                      </button>
                    ))}
                  </nav>
                  )}
                </div>
              )}

              {/* 秒杀视图：按折后价区间筛选 */}
              {(isDeals || isCampaign) && (
                <div className="mt-7">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.1em] text-charcoal">
                    Price
                  </p>
                  <div className="mt-2 flex items-center gap-1 pl-3 text-[12px] text-charcoal/60">
                    <input
                      type="number"
                      min="0"
                      placeholder="min"
                      value={priceMin}
                      onChange={(event) => setPriceMin(event.target.value)}
                      className="w-16 rounded border border-charcoal/20 px-1.5 py-1 text-[12px] tabular-nums"
                    />
                    <span>–</span>
                    <input
                      type="number"
                      min="0"
                      placeholder="max"
                      value={priceMax}
                      onChange={(event) => setPriceMax(event.target.value)}
                      className="w-16 rounded border border-charcoal/20 px-1.5 py-1 text-[12px] tabular-nums"
                    />
                  </div>
                </div>
              )}
      {brandIds.length !== 1 && (
        <div className="mb-6">
          <SectionHead
            label="Brand"
            open={sidebarOpen.brand ?? true}
            onToggle={() => toggleSection('brand')}
          />
          {sidebarOpen.brand !== false && (
            <nav className="mt-1.5 space-y-0.5 pl-1">
              <button
                type="button"
                onClick={() => setActiveBrandFilter(null)}
                className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] ${
                    !activeBrandFilter ? 'font-medium text-charcoal' : 'text-charcoal/65 hover:text-charcoal'
                  }`}
              >
                All brands
              </button>
              {(brandIds.length ? brandIds : brandList.map((brand) => brand.id)).map((id) => {
                const active = activeBrandFilter === id
                const name = brandList.find((brand) => brand.id === id)?.name || id.toUpperCase()
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveBrandFilter(active ? null : id)}
                    className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] ${
                        active ? 'font-medium text-charcoal' : 'text-charcoal/65 hover:text-charcoal'
                      }`}
                  >
                    {name}
                  </button>
                )
              })}
            </nav>
          )}
        </div>
      )}

              {/* 秒杀视图：按折扣力度筛选 */}

              
              {/* 合并页：两个品牌的主题系列命名不同 → 列出各自的名字（点一个就切到该品牌） */}
        {occasionDiffer && (
          <div className="mt-7">
            <SectionHead
              label={holidayLabel}
              open={sidebarOpen.occasion ?? true}
              onToggle={() => toggleSection('occasion')}
            />
            {sidebarOpen.occasion !== false && (
              <nav className="mt-1.5 space-y-0.5 pl-1">
                {occasionChoices.map((item) => {
                  const active =
                    activeBrandFilter === item.brandId &&
                    String(activeCategory || '') === String(TAG_VIEW.HOLIDAY)
                  return (
                    <button
                      key={item.brandId}
                      type="button"
                      onClick={() => {
                        setActiveBrandFilter(item.brandId)
                        handleViewChange(TAG_VIEW.HOLIDAY)
                      }}
                      className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] ${
                        active ? 'font-medium text-charcoal' : 'text-charcoal/65 hover:text-charcoal'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="shrink-0 text-[10px] uppercase tracking-[0.08em] text-charcoal/35">
                        {item.name}
                      </span>
                    </button>
                  )
                })}
              </nav>
            )}
          </div>
        )}

        {/* CATEGORY */}
              <SectionHead
                label="Category"
                open={sidebarOpen.category}
                onToggle={() => toggleSection('category')}
              />
              {sidebarOpen.category && (
                <nav className="mt-1.5 space-y-0.5 pl-1">
                  <button
                    type="button"
                    onClick={() => handleViewChange('All')}
                    className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] transition ${
                      activeCategory === 'All'
                        ? 'font-medium text-charcoal'
                        : 'text-charcoal/70 hover:text-charcoal'
                    }`}
                  >
                    <span className="truncate">All products</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-charcoal/40">
                      {catalogue.length}
                    </span>
                  </button>
                  {sidebarGroups.map((group) => {
                    const holdsActive = group.items.some((item) => item.name === activeCategory)
                    const open = openGroups[group.title] ?? holdsActive
                    return (
                      <div key={group.title}>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenGroups((current) => ({ ...current, [group.title]: !open }))
                          }
                          aria-expanded={open}
                          className="flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[14px] font-normal text-charcoal"
                        >
                          <span className="truncate capitalize">{group.title}</span>
                          <span className="shrink-0 text-[11px] tabular-nums text-charcoal/45">
                            {group.total}
                          </span>
                        </button>
                        {open && (
                          <div className="mt-1 space-y-1 pl-3">
                            {group.items.map((item) => (
                              <button
                                key={item.name}
                                type="button"
                                onClick={() => handleViewChange(item.name)}
                                className={`flex w-full items-baseline justify-between gap-2 py-1 text-left text-[13px] transition ${
                                  activeCategory === item.name
                                    ? 'font-medium text-charcoal'
                                    : 'text-charcoal/60 hover:text-charcoal'
                                }`}
                              >
                                <span className="truncate">{item.name}</span>
                                <span className="shrink-0 text-[10.5px] tabular-nums text-charcoal/35">
                                  {item.count}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </nav>
              )}

              {/* COLOR */}
              {colourOptions.length > 1 && (
                <div className="mt-7">
                  <SectionHead
                    label="Color"
                    open={sidebarOpen.color}
                    onToggle={() => toggleSection('color')}
                  />
                  {sidebarOpen.color && (
                    <>
                      <div className="mt-4 grid grid-cols-5 gap-x-2.5 gap-y-4">
                        {colourOptions.slice(0, colourShown).map((option) => {
                          const active = colourFilter.includes(option.name)
                          return (
                            <button
                              key={option.name}
                              type="button"
                              onClick={() => toggleInList(setColourFilter)(option.name)}
                              aria-pressed={active}
                              title={`${option.name} (${option.count})`}
                              className={`group/sw relative h-7 w-7 rounded-[2px] transition ${
                                active
                                  ? 'ring-2 ring-charcoal ring-offset-1'
                                  : 'ring-1 ring-charcoal/10 hover:ring-charcoal/40'
                              }`}
                              style={colourSwatchStyle(option.name)}
                            >
                              {/* 悬停气泡：深色圆角 + 小三角，参考独立站的做法 */}
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute -top-9 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-lg bg-charcoal px-2.5 py-1.5 text-[12px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/sw:opacity-100"
                              >
                                {option.name}
                                <span className="absolute left-1/2 top-full h-0 w-0 -translate-x-1/2 border-x-4 border-t-4 border-x-transparent border-t-charcoal" />
                              </span>
                            </button>
                          )
                        })}
                      </div>
                      {colourOptions.length > colourShown && (
                        <button
                          type="button"
                          onClick={() => setColourShown((current) => current + 12)}
                          className="mt-3 text-[11px] font-medium text-charcoal/70 hover:text-charcoal"
                        >
                          + Show more
                        </button>
                      )}
                      {colourShown > 12 && (
                        <button
                          type="button"
                          onClick={() => setColourShown(12)}
                          className="mt-3 ml-3 text-[11px] font-medium text-charcoal/70 hover:text-charcoal"
                        >
                          − Show less
                        </button>
                      )}
                      {colourFilter.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                      setColourFilter([])
                      handleViewChange('All')
                    }}
                          className="mt-3 text-[11px] text-charcoal/50 hover:text-charcoal hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* SIZE */}
              {sizeOptions.length > 0 && (
                <div className="mt-7">
                  <SectionHead
                    label="Size"
                    open={sidebarOpen.size}
                    onToggle={() => toggleSection('size')}
                  />
                  {sidebarOpen.size && (
                    <>
                      <nav className="mt-2 space-y-1">
                        {sizeOptions.slice(0, sizeShown).map(([name, count]) => {
                          const active = sizeFilter.includes(name)
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => toggleInList(setSizeFilter)(name)}
                              aria-pressed={active}
                              className={`flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[13px] transition ${
                                active
                                  ? 'font-semibold text-charcoal'
                                  : 'text-charcoal/65 hover:text-charcoal'
                              }`}
                            >
                              <span className="truncate">{name}</span>
                              <span className="shrink-0 text-[11.5px] tabular-nums text-charcoal/40">
                                {count}
                              </span>
                            </button>
                          )
                        })}
                      </nav>
                      {sizeFilter.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                      setSizeFilter([])
                      handleViewChange('All')
                    }}
                          className="mt-3 text-[11px] text-charcoal/50 hover:text-charcoal hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
    </div>
  )

  return (
    <div className="min-h-screen bg-cream">
      {/* 顶栏：Logo + 菜单 + 搜索同一行，滚动时整条吸顶；Hero 在它下面滚走。 */}
      <Header
        influencerName={influencerName}
        brands={brandList}
        brandIds={brandIds}
        activeBrandId={activeBrandFilter}
        onBrandTab={handleBrandTab}
        onBrandChange={selectBrand}
        canGoBack={cameFromAll && brandIds.length > 0}
          compactNav={brandIds.length === 1}
        search={<SearchBox value={query} onChange={setQuery} />}
        onHome={() => {
          /* 字标 = 回到全品牌。单品牌链接下品牌行只显示当前品牌，
           * 没有这条"退出口"红人就再也回不到全品牌了。 */
          selectBrand([])
          setActiveCategory('All')
          setHomeTick((tick) => tick + 1)
        }}
      >
        <SiteNav
          hideDesktopSearch
          showBrands={cameFromAll}
          onBrandHome={() => {
            handleViewChange('All')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          brands={brandList}
          brandIds={brandIds}
          onBrandChange={selectBrand}
          categories={navCategoryList}
        categoryGroups={categoryGroups}
        categoryGroupOrder={categoryGroupOrder}
          categoryCounts={categoryCounts}
          active={activeCategory}
          total={visibleCatalogue.length}
          onChange={handleViewChange}
          query={query}
          onQueryChange={setQuery}
          dealsCount={regularPool.length}
          campaignCount={campaignPool.length}
          campaignLabel={campaignTabLabel}
          tagCounts={tagCounts}
          bucketCounts={dealBucketCounts}
          dealStateCounts={dealStateCounts}
          saleZone={saleZone}
          dealState={dealState}
          dealBucket={dealBucket}
          onPickDealState={(id) => {
            setDealState(id === 'all' ? null : id)
            setSaleZone('deals')
          }}
          onPickDealBucket={(id) => {
            setDealBucket(id === 'all' ? null : id)
            setSaleZone('campaign')
          }}
          homeTick={homeTick}
          holidayLabel={holidayLabel}
        />
      </Header>

      {/* 面包屑：Home > Collection > 当前视图（参考站的做法，只有层级不抢戏） */}
      <nav
        aria-label="Breadcrumb"
        className="sticky top-[var(--site-nav-h,0px)] z-30 mx-auto w-full max-w-[88rem] bg-cream px-5 pt-4 pb-2 text-[11.5px] text-charcoal/55 sm:px-8 lg:px-10"
      >
        <ol className="flex items-center gap-2">
          <li>
            <button
              type="button"
              onClick={() => {
    /* 带品牌参数的链接都是"品牌专场"：Home 留在当前范围（All products + 回顶），
       只有真正没有品牌范围的入口才回品牌目录。 */
                if (brandIds.length > 0) {
                  handleViewChange('All')
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                  return
                }
                window.location.assign('/')
              }}
              className="transition hover:text-charcoal"
            >
              Home
            </button>
          </li>
          <li aria-hidden="true" className="text-charcoal/30">›</li>
          <li>
            <button
              type="button"
              onClick={() => {
                /* Collection = 当前品牌下的全部商品 */
                handleViewChange('All')
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              className="transition hover:text-charcoal"
            >
              Collection
            </button>
          </li>
          {/* 在 Shop（All）视图下，Collection 就是终点，不再多一个重复的末级。 */}
          {!(activeCategory === 'All' && !isFeaturedView) && (
            <>
              <li aria-hidden="true" className="text-charcoal/30">›</li>
              <li className="font-medium uppercase tracking-[0.04em] text-charcoal">
                {activeCategory.startsWith('group:')
                  ? activeCategory.slice('group:'.length)
                  : isFeaturedView
                  ? 'Featured'
                  : activeCategory === CAMPAIGN_TAB
                    ? 'Campaign'
                    : activeCategory === DEALS_TAB
                      ? 'Deals'
                      : activeCategory.startsWith('__')
                        ? activeCategory.replace(/^__/, '').replace(/__$/, '').toLowerCase().replace(/^./, (c) => c.toUpperCase())
                        : activeCategory}
              </li>
            </>
          )}
        </ol>
      </nav>

      {/* Bottom padding keeps the sticky bar off the last row */}
      {/* 手机端：Filter & sort 入口 + 视图切换（PC 有常驻左栏，不显示；Featured 不需要） */}
      {!isFeaturedView && (
      <div className="mx-auto flex w-full max-w-[88rem] items-center justify-between gap-3 px-5 pt-4 lg:hidden sm:px-8">
        <div className="flex items-center gap-2">
          <span className="text-[11.5px] text-charcoal/45">{visible.length} items</span>
          <div className="flex overflow-hidden rounded-md border border-charcoal/20">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              aria-label="Two columns"
              className={`px-2 py-1.5 text-[12px] ${viewMode === 'grid' ? 'bg-charcoal text-white' : 'text-charcoal/60'}`}
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                <rect x="2" y="3" width="12" height="1.6" rx="0.8" />
                <rect x="2" y="7.2" width="12" height="1.6" rx="0.8" />
                <rect x="2" y="11.4" width="12" height="1.6" rx="0.8" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              aria-label="One column"
              className={`px-2 py-1.5 text-[12px] ${viewMode === 'list' ? 'bg-charcoal text-white' : 'text-charcoal/60'}`}
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                <rect x="3" y="2" width="1.6" height="12" rx="0.8" />
                <rect x="7.2" y="2" width="1.6" height="12" rx="0.8" />
                <rect x="11.4" y="2" width="1.6" height="12" rx="0.8" />
              </svg>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new Event('close-site-drawer'))
            setFiltersOpen(true)
          }}
          className="flex items-center gap-2 rounded-full border border-charcoal/25 px-4 py-2 text-[12px] font-medium text-charcoal"
        >
          <span aria-hidden="true" className="text-[13px] leading-none">⛭</span>
          Filter &amp; sort
        </button>
      </div>
      )}

      {/* 手机筛选抽屉 */}
      {filtersOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close filters"
            onClick={() => setFiltersOpen(false)}
            className="absolute inset-0 bg-charcoal/30"
          />
          <div className="fade-up absolute inset-y-0 right-0 w-full max-w-[440px] overflow-y-auto bg-white px-5 pb-28 pt-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[12px] font-medium uppercase tracking-[0.16em] text-charcoal/70">
                Filter · {visible.length} products
              </span>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label="Close"
                className="flex h-7 w-7 items-center justify-center rounded-full text-charcoal/60"
              >
                ✕
              </button>
            </div>
            {sidebarFilters}
            <div className="mt-6 flex items-center gap-3 border-t border-charcoal/15 pt-4">
              <button
                type="button"
                onClick={() => {
                  setColourFilter([])
                  setSizeFilter([])
                  handleViewChange('All')
                }}
                className="text-[12px] font-medium uppercase tracking-[0.1em] text-charcoal underline underline-offset-4"
              >
                Clear all
              </button>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="ml-auto rounded-full bg-charcoal px-6 py-2.5 text-[13px] font-medium text-white"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="pb-24 pt-2 sm:pb-28 sm:pt-3">
        <div className="mx-auto flex w-full max-w-[88rem] gap-8 px-5 sm:px-8 lg:px-10">
          {/* 左侧分类栏：只有 PC 显示；手机上分类在抽屉里 */}
          {!isFeaturedView && activeCategory !== TAG_VIEW.BESTSELLER && (
          <aside className="hidden w-60 shrink-0 lg:block">
            <div className="sticky top-[calc(var(--site-nav-h,7rem)+1.25rem)] pb-10">
              {sidebarFilters}
            </div>
          </aside>
          )}

          <div className="min-w-0 flex-1">
        {/* 推荐位：只在 All + 无搜索时出现在网格上方，下方目录顺序不受影响。 */}
        {showFeatured && (
          <FeaturedSection
            /* 整行还没回来时先用索引行渲染（图占位），不要留白等网络。 */
            products={featuredRows.length ? featuredRows : featured}
            seed={featuredSeed}
            size={featuredSize}
            onSizeChange={changeFeaturedSize}
            sizeMin={FEATURED_SIZE_MIN}
            sizeMax={FEATURED_SIZE_MAX}
            sizeStep={FEATURED_SIZE_STEP}
            onShuffle={shuffleFeatured}
            showDivider={!isFeaturedView}
            linesFor={linesFor}
            amazonUrlFor={amazonUrlFor}
            onToggle={handleToggle}
            onIncrement={increment}
            onDecrement={decrement}
            onOpenDetail={setDetailProduct}
          /* 多品牌视图（?brand= 缺失或合并）才在卡片上显示品牌小标。 */
          showBrand={showBrandBadges || isCampaign}
          brandName={brandName}
            atCap={atCap}
          />
        )}

        {/* Featured 是独立视图：只显示推荐位，下面不再接常规目录。 */}
        {!isFeaturedView && (
        <ProductGrid
          viewMode={viewMode}
          pageSize={pageSize}
          products={visibleProducts}
          loading={loading}
          query={deferredQuery}
          error={catalogueStatus === 'error' ? getCatalogueError() : ''}
          onRetry={() => loadProducts().catch(() => {})}
          onClearSearch={() => setQuery('')}
          linesFor={linesFor}
          amazonUrlFor={amazonUrlFor}
          onToggle={handleToggle}
          onIncrement={increment}
          onDecrement={decrement}
          onOpenDetail={setDetailProduct}
          /* 这张网格在哪个面上：决定价格行和倒计时。
             卡片上的标签**不再看这个**：按 Lululemon 的做法，图片左上角只挂
             运营手填的属性标（Bestseller / New），大促和秒杀身份一律不上图
             （见 `trustBadgeFor`）。`zone` 仍然传给卡片，用于价格行。 */
          zone={
            isCampaign
              ? BADGE_ZONE.CAMPAIGN
              : isDeals
                ? BADGE_ZONE.REGULAR
                : BADGE_ZONE.CATALOGUE
          }
          /* 只有常规秒杀那屏需要跟着时钟走。 */
          now={isDeals ? dealNow : undefined}
          /* 大促专区的名字：`trustBadgeFor` 用它比对**自定义**活动名，避免
             运营把 `Spring Refresh` 这类名字填进 tag 之后又被当成属性标显示。
             词表认得的 Black Friday / Cyber Monday 不用它也摘得掉。 */
          campaign={isCampaign ? campaignTabLabel : ''}
          atCap={atCap}
        />
        )}

        {/* Paging lives here, not inside the grid, so the footer below it is
            always the last thing on the page — the staff link stays reachable
            no matter how many batches have been loaded. */}
        {!isFeaturedView && !loading && filtered.length > 0 && (more || deferredQuery || filtered.length > pageSize) && (
          <div className="mt-8 w-full px-5 text-center sm:px-8">
            {more ? (
              <>
                <button
                  type="button"
                  onClick={() => setLimit((current) => nextLimit(current, filtered.length, pageSize))}
                  className="rounded-full bg-white px-6 py-2.5 text-[13px] font-medium text-charcoal ring-1 ring-charcoal/10 transition hover:ring-charcoal/25 active:scale-[0.97]"
                >
                  Load more
                </button>
                <p className="mt-2 text-[11px] tabular-nums text-charcoal-light" aria-live="polite">
                  Showing {visibleProducts.length} of {filtered.length}
                  {deferredQuery ? ' matches' : ' styles'}
                </p>
              </>
            ) : (
              <p className="text-[11px] tabular-nums text-charcoal-light/70" aria-live="polite">
                {deferredQuery
                  ? `${filtered.length} ${filtered.length === 1 ? 'match' : 'matches'} for “${deferredQuery.trim()}”`
                  : `That's all ${filtered.length} styles`}
              </p>
            )}
          </div>
        )}

        {!loading && (
          <footer className="mt-14 w-full px-5 text-center sm:px-8">
            {/* 品牌使命在上面、配货声明在下面：前者是"我们为什么做这个"，后者是
               流程条款。同字号、更淡一档灰度 —— 它是全页最轻的一句，但位置在
               免责之上，因为一句使命不该排在条款后面。 */}
            <p className="mt-2 text-[11px] leading-relaxed text-charcoal-light/60">
              For ZBY internal creators only. Please do not share without permission.
            </p>
            {/* Staff way in — quiet by design, see StaffAccess.jsx */}
            <div className="mt-5">
              <StaffAccess />
            </div>
          </footer>
        )}
          </div>
        </div>
      </main>

      <FlyingToCart fly={fly} onDone={() => setFly(null)} />

        {/* Surprise Me：悬浮入口（进入页面后自动隐藏） */}
        <SurpriseMeButton
          hidden={cartOpen || isFeaturedView}
          onEnter={() => {
            if (!isFeaturedView) handleViewChange(FEATURED_VIEW)
          }}
        />

        <PullToRefresh onRefresh={refreshCatalogue} />

      {/* 购物车抽屉打开时收起悬浮条，避免遮挡 */}
      {!cartOpen && (
      <BottomBar
        styles={visible.styles}
        variants={visible.variants}
        units={visible.units}
        onOpenCart={() => setCartOpen(true)}
        onGenerate={handleGenerate}
      />
      )}

      <CartDrawer
        open={cartOpen}
        items={cartItems}
        styles={visible.styles}
        variants={visible.variants}
        units={visible.units}
        maxItems={maxItems}
        atCap={atCap}
        onIncrement={increment}
        onDecrement={decrement}
        onRemove={remove}
        onClearAll={handleClearAll}
        onRemoveSoldOut={handleRemoveSoldOut}
        onRemoveTeaser={handleRemoveTeaser}
        onEdit={handleEditFromCart}
        onGenerate={handleGenerate}
        onClose={() => setCartOpen(false)}
      />

      <ProductDetail
        product={detailProduct}
        open={!!detailProduct}
        atCap={atCap}
        maxItems={maxItems}
        /* 从 🔥 大促专区点开的详情页，活动身份同样不挂（见 badgeStackFor
           ／ ProductDetail 的注释）。弹层打开时分类栏被遮住，所以当前 tab
           就是它被点开时的 tab。 */
        inCampaign={isCampaign}
        campaign={isCampaign ? campaignTabLabel : ''}
        lines={detailLines}
        onAdd={handleAddFromDetail}
        onIncrement={increment}
        onDecrement={decrement}
        onRemove={remove}
        onClose={() => setDetailProduct(null)}
      />

      <CodeModal
        open={codeModal.open}
        code={codeModal.code}
        totalStyles={codeModal.styles}
        totalUnits={codeModal.units}
        influencerName={influencerName}
        onClose={() => setCodeModal({ open: false, code: '', styles: 0, units: 0 })}
        showToast={showToast}
      />

      <OnboardingGuide
        open={guideOpen}
        onOpen={() => setGuideOpen(true)}
        onClose={closeGuide}
      />

      <Toast toasts={toasts} />
    </div>
  )
}


/**
 * 侧栏分节标题：左边小号大写标签，右边 +/−。参考图的做法 —— 只有这两样，
 * 没有卡片、没有底色、没有圆角，靠字距和间距分层。
 */
function SectionHead({ label, open, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex w-full items-center justify-between gap-2 pt-1 text-left"
    >
      <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-charcoal">
        {label}
      </span>
      <span aria-hidden="true" className="text-[13px] leading-none text-charcoal/70">
        {open ? '－' : '＋'}
      </span>
    </button>
  )
}
