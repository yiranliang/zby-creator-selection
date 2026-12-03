/**
 * Brand Home 的编辑文案
 * ────────────────────
 * 只放「内容」，品牌清单仍然完全来自 useBrands() / public.brands。
 * 没有在这里的品牌会退回数据库里的名称 + 中性占位文案，不会崩。
 *
 * cover：public/brands/covers/ 下的正式封面图（ccb 为高清 jpg）。
 */
export const BRAND_EDITORIAL = {
  ccb: {
    category: 'WORKWEAR',
    statement: 'Workwear, Without Compromise.',
    description: 'Polished office pieces with an easy, modern silhouette.',
    cover: '/brands/covers/ccb.jpg',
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
    cover: '/brands/covers/tkn.jpg',
  },
  fs: {
    category: 'ACTIVEWEAR',
    statement: 'A Global Lifestyle Symbol Balancing Health, Fashion and Sustainability.',
    description: 'A global lifestyle label for movement and everyday comfort.',
    cover: '/brands/covers/fs.jpg',
  },
  sdms: {
    category: 'KNITWEAR',
    statement: 'Casual & Stylish, Inclusive & Diverse',
    description: 'Inclusive knitwear designed to feel as good as it looks.',
    cover: '/brands/covers/sdms.jpg',
  },
  wr: {
    category: 'DRESSES',
    statement: 'Beauty Has No Single Definition — It’s Defined by You.',
    description: 'Occasion-ready dresses in soft, feminine shapes.',
    cover: '/brands/covers/wr.jpg',
  },
  fy: {
    category: 'EVERYDAY DENIM',
    statement: 'Every Movement, Every Breath, Designed for the Body.',
    description: 'Denim built for ease, from desk to weekend.',
    cover: '/brands/covers/fy.jpg',
  },
  hlm: {
    category: "KID'S WEAR",
    statement: 'Comfortable, Versatile Clothing for Every Moment of Childhood.',
    description: 'Play-ready kidswear with soft fabrics and easy fits.',
    cover: '/brands/covers/hlm.avif',
  },
  rct: {
    category: "MEN'S WEAR",
    statement: 'One Brand, Every You.',
    description: 'Modern menswear staples for work and off-duty days.',
    cover: '/brands/covers/rct.jpg',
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
