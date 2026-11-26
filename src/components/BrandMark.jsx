import { useState } from 'react'

/**
 * 品牌标识：优先 logo，加载失败或没有 logo_url 时回退到名称。
 *
 * 高度固定（桌面 24px / 手机 22px）、宽度自适应，`object-contain` 保证
 * 不拉伸不裁切；外部不再加边框或阴影，让 logo 自己承担视觉重量。
 */
export default function BrandMark({ brand, active = false, className = '' }) {
  const [failed, setFailed] = useState(false)
  const src = brand?.logoUrl || `/brands/${brand?.id}.png`
  const showImage = Boolean(brand?.logoUrl || brand?.id) && !failed

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {showImage && (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          onError={() => setFailed(true)}
          className={`h-[22px] w-auto shrink-0 object-contain sm:h-[24px] ${
            active ? 'opacity-100' : 'opacity-70'
          }`}
        />
      )}
      <span
        className={`whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.1em] transition ${
          active ? 'text-accent' : 'text-charcoal/50'
        }`}
      >
        {brand?.name || brand?.id}
      </span>
    </span>
  )
}
