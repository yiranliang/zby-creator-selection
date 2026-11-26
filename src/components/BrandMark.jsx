import { useState } from 'react'

/**
 * 品牌标识：优先 logo，加载失败或没有 logo_url 时回退到名称。
 *
 * 高度固定（桌面 24px / 手机 22px）、宽度自适应，`object-contain` 保证
 * 不拉伸不裁切；外部不再加边框或阴影，让 logo 自己承担视觉重量。
 */
export default function BrandMark({ brand, active = false, className = '', variant = 'row' }) {
  const [failed, setFailed] = useState(false)
  const src = brand?.logoUrl || `/brands/${brand?.id}.png`
  const showImage = Boolean(brand?.logoUrl || brand?.id) && !failed

  return (
    <span className={`inline-flex items-center ${className}`}>
      {showImage ? (
        <img
          src={src}
          alt={brand?.name || ''}
          title={brand?.name || ''}
          onError={() => setFailed(true)}
          className={`shrink-0 object-contain transition ${
            variant === 'menu'
              ? 'h-5 w-20 object-left'
              : 'h-6 w-auto max-w-[96px] sm:h-7'
          } ${active ? 'opacity-100' : 'opacity-70 hover:opacity-100'}`}
        />
      ) : (
        <span
          className={`whitespace-nowrap text-[12px] font-medium uppercase tracking-[0.1em] transition ${
            active ? 'text-accent' : 'text-charcoal/55'
          }`}
        >
          {brand?.name || brand?.id}
        </span>
      )}
    </span>
  )
}
