import { useEffect, useState } from 'react'
import {
  brandName,
  getBrands,
  loadBrands,
  subscribeBrands,
  getBrandStatus,
} from '../store/brandStore.js'

/**
 * 品牌字典的 React 订阅。
 *
 * 第一次挂载时拉一次；之后由 `subscribeBrands` 推更新（`__setBrandsForTests`
 * 也会触发，所以测试里不需要真的连库）。
 */
export function useBrands() {
  const [brands, setBrands] = useState(() => getBrands())
  const [status, setStatus] = useState(() => getBrandStatus())

  useEffect(() => {
    let alive = true
    const sync = () => {
      if (!alive) return
      setBrands(getBrands())
      setStatus(getBrandStatus())
    }
    const unsubscribe = subscribeBrands(sync)
    loadBrands().catch(() => {})
    sync()
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  return {
    brands,
    status,
    /** id → 展示名（未知 id 回退成大写 id） */
    nameOf: brandName,
  }
}
