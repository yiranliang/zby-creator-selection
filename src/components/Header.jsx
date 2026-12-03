import { memo, useEffect, useRef } from 'react'
import { brandConfig } from '../data/products.js'
import { parseBrandParam } from '../utils/brand.js'
import { useBrands } from '../hooks/useBrands.js'
import BrandMark from './BrandMark.jsx'

/* ── 圣诞装饰的数据 ──
 *
 * 全部**确定性生成**（不用 `Math.random`）：React 重渲染时同一批点、同一个
 * 位置，不会"重新下一场雪"；构建产物也稳定。
 *
 * 26 个雪点是有意控制的：再多也只是同一屏里更密的噪点，而每个都在跑一条
 * transform 动画 —— 手机上一个都看不见的细节不值得付这个钱。 */
const SNOWFLAKES = Array.from({ length: 26 }, (_, index) => ({
  left: (index * 37) % 100,
  delay: -((index * 7) % 18),
  duration: 9 + (index % 5) * 2.5,
  size: 2 + (index % 3),
  opacity: 0.3 + (index % 4) * 0.15,
}))

/* ── 彩灯串 ──
 *
 * 一条下垂两次的深色灯线（SVG 虚线画成"小珠子"），灯泡挂在线上垂下来的
 * 细丝末端 —— 和参考图同一个思路，但不是同一条：参考图是黑线 + 红绿小球，
 * 这里是**红/绿/金**三色、长度错落、线更细更淡。
 *
 * 全部确定性生成（`Array.from` + 固定数组，不用 `Math.random`）：重渲染不会
 * 换一种挂法，构建产物也稳定。`wireY()` 和 SVG 里那条 `Q` 曲线是同一条抛物线，
 * 所以灯泡永远挂在线上，不会飘。
 */
const BULB_COLORS = ['#c62828', '#2f7d4f', '#c9a227']
const STRANDS = [16, 26, 20, 30, 14, 24, 28, 18, 30, 16, 26, 20]
/* 灯线是一条二次贝塞尔：`M0 2 Q25 56 50 4 Q75 56 100 2`（两段，各占一半宽）。
 * x 在 t 上是线性的，所以灯泡的垂挂点可以直接用同一个公式算出来 —— 不靠眼睛
 * 估、也不会因为视口宽度变化而漂。 */
function wireYAt(pct) {
  const t = (pct % 50) / 50
  const y0 = 2
  const y1 = pct < 50 ? 4 : 2
  const ctrl = 56
  return (1 - t) ** 2 * y0 + 2 * (1 - t) * t * ctrl + t ** 2 * y1
}

const GARLAND = Array.from({ length: 12 }, (_, index) => {
  const pct = 4 + index * 8
  return {
    pct,
    wireY: wireYAt(pct),
    strand: STRANDS[index % STRANDS.length],
    color: BULB_COLORS[index % BULB_COLORS.length],
  }
})

/**
 * Header
 * ───────
 * 两层，职责不同：
 *
 *   1. **顶栏（sticky）**：Logo + 导航菜单 + 搜索 + 红人标识。滚下去之后它是
 *      唯一留在屏幕上的那一层 —— 所以菜单和搜索都放在这里，不用再滚回顶部。
 *   2. **Hero（普通流）**：灯带、雪花、欢迎语。滚动时它正常被推走，把屏幕让给
 *      商品 —— 这正是"中间蓝色那块折叠掉"的效果。
 *
 * 顶栏把自己量出来的高度写进 `--site-nav-h`，`Featured for You` 里的吸顶
 * Shuffle 用这个值当 `top`，所以永远不会被顶栏盖住。
 *
 * 圣诞装饰（雪、灯带、积雪边缘）全在这里：纯 CSS + 内联样式，零图片、零请求；
 * 所有装饰层 `aria-hidden` + `pointer-events-none`，不挡点击、不进无障碍树。
 */
function Header({ influencerName, children, onHome, brands = [], brandIds = [], activeBrandId = null, onBrandTab, onBrandChange, search, canGoBack = false, compactNav = false }) {

  /* 单品牌链接（?brand=fs）时，左上角显示这个品牌的名字与字标；
   * 不带参数 / all / 混合视图时退回站点默认品牌。 */
  const linkedBrand = brandIds.length === 1 ? brands.find((entry) => entry.id === brandIds[0]) : null
  const displayName = linkedBrand?.name || brandConfig.groupName || brandConfig.name
  /* 多品牌链接（?brand=a,b）：并排显示这两个品牌的 logo 与名称 */
  const linkedBrands =
    brandIds.length > 1 ? brands.filter((brand) => brandIds.includes(brand.id)) : []
  const logoText = (displayName || 'S').trim().charAt(0).toUpperCase()
  const logoUrl = linkedBrand ? linkedBrand.logoUrl || "/brands/" + linkedBrand.id + ".png" : ""
  const barRef = useRef(null)

  useEffect(() => {
    const node = barRef.current
    if (!node || typeof ResizeObserver !== 'function') return undefined
    const publish = () => {
      document.documentElement.style.setProperty(
        '--site-nav-h',
        `${Math.round(node.getBoundingClientRect().height)}px`,
      )
    }
    publish()
    const observer = new ResizeObserver(publish)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      {/* ── 顶栏：吸顶 ── */}
      <header
        ref={barRef}
        className="sticky top-0 z-40 border-b border-charcoal/[0.07] bg-cream"
      >
        <div className="relative flex h-12 w-full items-center gap-4 px-5 sm:h-14 sm:px-8">
          {Boolean(canGoBack) && (
            <button
              type="button"
              onClick={() => onHome?.()}
              aria-label="All brands"
              className="-ml-1 flex w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md py-1 text-charcoal/70 transition hover:bg-charcoal/[0.06] hover:text-charcoal"
            >
              <span className="text-[15px] leading-none">←</span>
              <span className="text-[8.5px] font-medium uppercase leading-none tracking-[0.04em]">
                Other Brands
              </span>
            </button>
          )}

          {/* Brand —— 点它回到 All products（和"点 logo 回首页"的通行习惯一致）。 */}
          <button
            type="button"
            onClick={() => {
              /* 只有"从全部品牌进来的"才允许点 logo 回去；
               * BD 直发的 ?brand=xxx 是品牌专场，点它不做跳转。 */
              if (canGoBack) onHome?.()
            }}
            aria-label={canGoBack ? 'Back to all products' : undefined}
            aria-disabled={!canGoBack}
            className={`flex shrink-0 items-center gap-3 rounded-xl text-left transition ${
              canGoBack ? 'active:scale-[0.98]' : 'cursor-default'
            }`}
          >
            {/* 图标：只有单品牌链接才显示字标/logo；全品牌视图纯文字。 */}
            {linkedBrands.length > 0 && (
              <div className="order-2 flex items-center gap-2">
                {linkedBrands.map((brand) => (
                  <img
                    key={brand.id}
                    src={brand.logoUrl || `/brands/${brand.id}.png`}
                    alt={brand.name}
                    title={brand.name}
                    className="h-7 w-auto max-w-[96px] object-contain"
                  />
                ))}
              </div>
            )}

            {linkedBrand && (
            <div className="relative">
              {/* 字母 S：就是一句**普通文本**，衬线体 + 半粗，靠 flex 居中。
                  没有 SVG 路径、没有 transform、没有旋转 —— 任何"手画"的曲线在
                  36px 的小方块里都会被缩放成歪的，直接用系统字体最稳。 */}
              {logoUrl ? (
                /* 品牌 logo 多为横版（如 FISOEW / CICY BELL），方块里裁切会只剩一半，
                   所以按高度自适应、宽度放开。 */
                <img
                  src={logoUrl}
                  alt={displayName}
                  className="h-10 w-auto max-w-[180px] object-contain sm:h-11"
                />
              ) : (
                <div className="flex h-9 w-9 select-none items-center justify-center rounded-xl bg-accent leading-none text-white sm:h-10 sm:w-10">
                  <span className="font-serif text-[17px] font-semibold leading-none tracking-normal sm:text-[19px]">
                    {logoText}
                  </span>
                </div>
              )}

              {/* 圣诞帽：纯 CSS，只在字母字标时显示（有 logo 图时不压图）。 */}
{!logoUrl && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-1 -top-2 z-10 block h-4 w-4 rotate-[7deg]"
              >
                <span className="absolute bottom-[3px] left-1/2 h-0 w-0 -translate-x-1/2 border-b-[9px] border-l-[6px] border-r-[6px] border-b-red-600 border-l-transparent border-r-transparent" />
                <span className="absolute bottom-0 left-0 h-[3px] w-full rounded-full bg-white ring-1 ring-charcoal/10" />
                <span className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-white ring-1 ring-charcoal/10" />
              </span>
              )}
            </div>
            )}
            {!linkedBrand && (
              <div className="order-1 leading-tight">
                <div className="text-[15px] font-semibold tracking-[0.04em] text-charcoal sm:text-base">
                  {displayName}
                </div>
                <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-charcoal-light/70">
                  Creator Selection
                </div>
              </div>
            )}
          </button>

          {/* 品牌：和 ZBY Group 同一行，横向可滚动 */}
          {brands.length > 1 && brandIds.length !== 1 && (
            <div className="flex min-w-0 flex-1 items-stretch justify-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {brands
              .filter((brand) => brandIds.length === 0 || brandIds.includes(brand.id))
              .map((brand) => {
                const active = activeBrandId ? String(activeBrandId) === String(brand.id) : brandIds.includes(brand.id)
                return (
                  <button
                    key={brand.id}
                    type="button"
                    onClick={() => (onBrandTab ? onBrandTab(brand.id) : onBrandChange?.([brand.id]))}
                    aria-pressed={active}
                    title={brand.name}
                    className="relative flex min-w-[88px] shrink-0 items-center justify-center border-r border-charcoal/10 px-3 transition last:border-r-0"
                  >
                    <BrandMark brand={brand} active={active} />
                  </button>
                )
              })}
            </div>
          )}

          {/* 单品牌：导航直接放在第一行中间，不再单独占一行 */}
          {compactNav && (
            <div className="hidden min-w-0 flex-1 items-center justify-center lg:flex">
              {children}
            </div>
          )}

          {/* 搜索：与品牌同一行，靠最右（手机端在抽屉里） */}
          {search && <div className="ml-auto hidden w-[220px] shrink-0 items-center lg:flex">{search}</div>}

          {/* Creator handle */}
          {influencerName && (
            <div className="ml-auto flex shrink-0 items-center gap-2 rounded-full border border-charcoal/10 bg-white/70 px-3 py-1.5 sm:ml-0">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              <span className="max-w-[120px] truncate text-xs font-medium capitalize text-charcoal">
                {influencerName}
              </span>
            </div>
          )}
        </div>
        {/* 第二行：全品牌 / 多品牌才有；单品牌导航已在第一行 */}
        {!compactNav && (
          <div className="absolute right-3 top-1.5 flex items-center gap-4 lg:static lg:h-9 lg:w-full lg:justify-center lg:gap-5 lg:overflow-visible lg:border-t lg:border-charcoal/[0.05] lg:px-5 lg:py-0 sm:lg:px-8">
            {children}
          </div>
        )}

      </header>

      {/* ── Hero：普通流，滚走 ── */}

    </>
  )
}

/* Memoised: only `influencerName` can change it, and that never changes while
 * she shops. Without this, every cart tap and every keystroke in the search box
 * re-rendered the whole header for nothing. */
export default memo(Header)
