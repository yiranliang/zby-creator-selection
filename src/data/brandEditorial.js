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
    category: 'CONTEMPORARY STYLE',
    statement: 'Express Your Everyday Style.',
    description: 'Modern everyday pieces with an easy, confident attitude.',
    cover: '/brands/covers/fs.jpg',
  },
  sdms: {
    category: 'KNITWEAR',
    statement: 'Comfort Meets Everyday Style.',
    description: 'Inclusive knitwear designed to feel as good as it looks.',
    cover: '/brands/covers/sdms.jpg',
  },
  wr: {
    category: 'FEMININE STYLE',
    statement: 'Feel Good, Look Beautiful.',
    description: 'Soft, feminine shapes made for real occasions.',
    cover: '/brands/covers/wr.jpg',
  },
  fy: {
    category: 'EFFORTLESS STYLE',
    statement: 'Light, Easy, and Naturally You.',
    description: 'Uncomplicated pieces that move from desk to weekend.',
    cover: '/brands/covers/fy.jpg',
  },
  hlm: {
    category: 'EVERYDAY FASHION',
    statement: 'Your Style, Your Everyday Story.',
    description: 'Easy, versatile wardrobe pieces for daily wear.',
    cover: '/brands/covers/hlm.avif',
  },
  rct: {
    category: 'CASUAL STYLE',
    statement: 'Made for Your Everyday Moments.',
    description: 'Relaxed staples built for workdays and days off.',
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
