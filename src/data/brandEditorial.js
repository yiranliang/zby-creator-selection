/**
 * Brand Home 的编辑文案
 * ────────────────────
 * 只放「内容」，品牌清单本身仍然完全来自 useBrands() / public.brands。
 * 没有在这里的品牌会退回数据库里的名称 + 中性占位文案，不会崩。
 *
 * 图片：目前 public/brands 只有 9 个 logo，没有品牌封面图；
 * 因此 `cover` 留空 —— 卡片会用中性的占位区域，而不是拿 logo 冒充主视觉。
 * 等有了正式封面图，把 URL 填到对应品牌的 cover 即可。
 */
export const BRAND_EDITORIAL = {
  ccb: {
    category: 'WORKWEAR',
    statement: 'Confidence in Every Look.',
    description: 'Polished office pieces with an easy, modern silhouette.',
    cover: '/brands/covers/ccb.avif',
  },
  ctg: {
    category: 'SHOES',
    statement: 'Style Should Not Be Defined by Markup.',
    description: 'Considered footwear and everyday essentials at a fair price.',
    cover: '/brands/covers/ctg.avif',
  },
  tkn: {
    category: 'CASUAL WEAR',
    statement: 'Less Overthinking, More You.',
    description: 'Relaxed casual layers made for repeat wear.',
    cover: '',
  },
  fs: {
    category: 'ACTIVEWEAR',
    statement: 'Balance Health, Fashion and Sustainability.',
    description: 'A global lifestyle label for movement and everyday comfort.',
    cover: '',
  },
  sdms: {
    category: 'KNITWEAR',
    statement: 'Comfort Meets Everyday Style.',
    description: 'Inclusive knitwear designed to feel as good as it looks.',
    cover: '',
  },
  wr: {
    category: 'DRESSES',
    statement: "Beauty Has No Single Definition — It's Defined by You.",
    description: 'Occasion-ready dresses in soft, feminine shapes.',
    cover: '',
  },
  fy: {
    category: 'EVERYDAY DENIM',
    statement: 'Every Movement, Every Breath, Designed for the Body.',
    description: 'Denim built for ease, from desk to weekend.',
    cover: '',
  },
  hlm: {
    category: "KID'S WEAR",
    statement: 'Comfortable, Versatile Clothing for Every Moment of Childhood.',
    description: 'Play-ready kidswear with soft fabrics and easy fits.',
    cover: '',
  },
  rct: {
    category: "MEN'S WEAR",
    statement: 'One Brand, Every You.',
    description: 'Modern menswear staples for work and off-duty days.',
    cover: '',
  },
}

/** 取某个品牌的编辑文案（缺失时返回中性兜底，保证渲染不崩）。 */
export function editorialFor(brandId) {
  return (
    BRAND_EDITORIAL[String(brandId || '').toLowerCase()] || {
      category: '',
      statement: '',
      description: '',
      cover: '',
    }
  )
}
