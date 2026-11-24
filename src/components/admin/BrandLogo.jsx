import { useState } from 'react'

/**
 * 品牌 Logo
 *
 * `brands.logo_url` 有值就用它；没有就按约定路径 `/brands/<id>.png` 兜底
 * （29-brand-logos.sql 还没跑时也能看到图）。图片加载失败退回首字母，
 * 界面上永远不留破图。
 */
export default function BrandLogo({ brand, className = 'max-h-full w-auto max-w-full object-contain' }) {
  const [failed, setFailed] = useState(false)
  const src = brand?.logoUrl || `/brands/${brand?.id}.png`

  if (!brand || failed) {
    return (
      <span className="font-serif text-[16px] font-semibold text-charcoal">
        {(brand?.name || brand?.id || '?').charAt(0).toUpperCase()}
      </span>
    )
  }

  return (
    <img
      src={src}
      alt={brand.name || brand.id}
      onError={() => setFailed(true)}
      className={className}
    />
  )
}
