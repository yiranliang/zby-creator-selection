import { memo, useEffect, useRef } from 'react'
import { brandConfig } from '../data/products.js'
import { parseBrandParam } from '../utils/brand.js'
import { useBrands } from '../hooks/useBrands.js'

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
function Header({ influencerName, children, onHome, brands = [], brandIds = [], onBrandChange }) {

  /* 单品牌链接（?brand=fs）时，左上角显示这个品牌的名字与字标；
   * 不带参数 / all / 混合视图时退回站点默认品牌。 */
  const linkedBrand = brandIds.length === 1 ? brands.find((entry) => entry.id === brandIds[0]) : null
  const displayName = linkedBrand?.name || brandConfig.groupName || brandConfig.name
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
        className="sticky top-0 z-40 border-b border-charcoal/[0.07] bg-cream/95 backdrop-blur-md"
      >
        {/* 品牌行（AE 风格）：平级品牌 tab，只放 logo，点击原地过滤。
            单品牌链接（brandIds 只有 1 个）时不显示其它品牌 —— 那是品牌专场。 */}
        {brands.length > 1 && (brandIds.length !== 1 || brands.some((b) => b.id === brandIds[0])) && (
          <div className="flex h-10 items-center gap-4 overflow-x-auto px-5 sm:px-8">
            {brandIds.length !== 1 && (
              <button
                type="button"
                onClick={() => onBrandChange?.([])}
                className="shrink-0 text-[11px] font-medium tracking-[0.08em] text-charcoal/70 transition hover:text-charcoal"
              >
                All brands
              </button>
            )}
            {brands
              .filter((brand) => brandIds.length !== 1 || brand.id === brandIds[0])
              .map((brand) => {
                const active = brandIds.includes(brand.id)
                return (
                  <button
                    key={brand.id}
                    type="button"
                    onClick={() => onBrandChange?.([brand.id])}
                    aria-pressed={active}
                    title={brand.name}
                    className={`shrink-0 transition ${active ? 'opacity-100' : 'opacity-45 hover:opacity-80'}`}
                  >
                    <img
                      src={brand.logoUrl || `/brands/${brand.id}.png`}
                      alt={brand.name}
                      className="h-4 w-auto max-w-[92px] object-contain"
                    />
                  </button>
                )
              })}
          </div>
        )}

        <div className="flex h-14 w-full items-center gap-4 px-5 sm:h-16 sm:px-8">
          {/* Brand —— 点它回到 All products（和"点 logo 回首页"的通行习惯一致）。 */}
          <button
            type="button"
            onClick={() => onHome?.()}
            aria-label="Back to all products"
            className="flex shrink-0 items-center gap-3 rounded-xl text-left transition active:scale-[0.98]"
          >
            {/* 图标：只有单品牌链接才显示字标/logo；全品牌视图纯文字。 */}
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
                  className="h-8 w-auto max-w-[132px] object-contain sm:h-9"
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
            <div className="leading-tight">
              <div className="text-[15px] font-semibold tracking-[0.04em] text-charcoal sm:text-base">
                {displayName}
              </div>
              <div className="mt-0.5 hidden text-[11px] tracking-wider text-charcoal-light sm:block">
                {linkedBrand ? 'SELECTION' : 'ALL BRANDS'}
              </div>
            </div>
          </button>

          {/* 导航菜单 + 搜索（由 SelectionPage 传进来） */}
          {children}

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
      </header>

      {/* ── Hero：普通流，滚走 ── */}
      <section aria-label="Welcome" className="relative overflow-hidden bg-cream">
        {/* 飘雪：只动 transform（合成器线程），层级压在文字下面 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
        >
          {SNOWFLAKES.map((flake, index) => (
            <span
              key={index}
              className="header-snow-dot"
              style={{
                left: `${flake.left}%`,
                width: flake.size,
                height: flake.size,
                opacity: flake.opacity,
                animationDelay: `${flake.delay}s`,
                animationDuration: `${flake.duration}s`,
              }}
            />
          ))}
        </div>

        <div className="relative z-10 w-full px-5 pb-8 pt-0 sm:px-8 sm:pb-10">
          {/* 彩灯串：一条两次下垂的灯线 + 12 颗错落的灯泡（纯 CSS/SVG） */}
          <div aria-hidden="true" className="relative mt-0 h-[88px] w-full select-none">
            <svg
              viewBox="0 0 100 88"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
            >
              <path
                d="M0 2 Q25 56 50 4 Q75 56 100 2"
                fill="none"
                stroke="#2B2B2B"
                strokeOpacity="0.5"
                strokeWidth="1"
                strokeLinecap="round"
                strokeDasharray="0.4 2.6"
                pathLength="100"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {GARLAND.map((bulb) => (
              <span
                key={bulb.pct}
                className="absolute flex -translate-x-1/2 flex-col items-center"
                style={{ left: `${bulb.pct}%`, top: `${bulb.wireY}px` }}
              >
                <span
                  className="block w-px"
                  style={{ height: `${bulb.strand}px`, background: "rgba(43,43,43,0.22)" }}
                />
                <span
                  className="block h-3 w-3 rounded-full"
                  style={{ background: bulb.color, boxShadow: `0 0 6px ${bulb.color}55` }}
                />
              </span>
            ))}
          </div>

          {/* Welcome —— 桌面端副标题跟在标题**后面**同一行；手机上自动换到下一行。 */}
          <div className="mt-5 flex flex-col gap-1 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-4 sm:gap-y-1">
            <h1 className="text-[26px] font-semibold leading-snug tracking-tight text-charcoal sm:text-4xl">
              <span aria-hidden="true" className="mr-1.5 align-baseline text-[0.62em] text-red-600">
                ❄
              </span>
              {brandConfig.welcome}
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-charcoal-light sm:max-w-2xl sm:text-[15px]">
              {brandConfig.tagline}
            </p>
          </div>
        </div>

        {/* 屋檐积雪：一排半圆遮罩，压在 Hero 的底边上。 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10"
        >
          <div className="header-snowdrift" />
        </div>
      </section>
    </>
  )
}

/* Memoised: only `influencerName` can change it, and that never changes while
 * she shops. Without this, every cart tap and every keystroke in the search box
 * re-rendered the whole header for nothing. */
export default memo(Header)
