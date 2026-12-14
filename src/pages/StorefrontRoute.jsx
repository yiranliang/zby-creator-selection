import { useEffect, useState } from 'react'
import SelectionPage from './SelectionPage.jsx'
import BrandHome from './BrandHome.jsx'
import { parseBrandParam } from '../utils/brand.js'

/**
 * 前台入口分流
 * ────────────
 * 读的是**浏览器地址栏**（window.location.search）——和商品页一直以来的做法一致。
 * HashRouter 的 location.search 是 hash 内的查询串，和 `?brand=` 不在同一层，
 * 用它会让所有链接都落回 Home。
 *
 * 没有品牌范围（`/`、`?brand=all`、无效 ID 解析为空）→ Brand Home；
 * 有品牌范围 → 原来的 SelectionPage（逻辑完全不动）。
 */
export default function StorefrontRoute() {
  const [search, setSearch] = useState(() =>
    typeof window === 'undefined' ? '' : window.location.search,
  )

  useEffect(() => {
    const sync = () => setSearch(window.location.search)
    window.addEventListener('popstate', sync)
    window.addEventListener('sdm:brandscope', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('sdm:brandscope', sync)
    }
  }, [])

  const ids = parseBrandParam(search).ids
  const paidOnly = new URLSearchParams(search).get('paid') === '1'
  if (!ids.length) return <BrandHome paidOnly={paidOnly} />
  return <SelectionPage paidOnly={paidOnly} />
}
