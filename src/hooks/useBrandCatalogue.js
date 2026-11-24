import { useEffect, useRef, useState } from 'react'
import {
  getBrandCatalogue,
  loadBrandCatalogue,
  subscribeProducts,
} from '../store/productStore.js'

/**
 * 品牌专属控制台的数据源。
 *
 * 和后台全局目录（`useProducts`）**完全分开**：
 *   · 全局目录服务「解码查单」和「全部品牌总览」，必须是全部商品；
 *   · 品牌页只拉 `brand_id = 当前品牌`，请求层就过滤（不是拉全量再前端筛）。
 *
 * 任何写操作（新增/编辑/导入/隐藏）都会触发 store 的全局通知，这里跟着重拉一次
 * 本品牌列表 —— 否则品牌页会停在旧数据上。
 */
export function useBrandCatalogue(brandId) {
  const [rows, setRows] = useState(() => getBrandCatalogue(brandId))
  const [loading, setLoading] = useState(!rows.length)
  const [error, setError] = useState('')
  const timer = useRef(0)

  useEffect(() => {
    let alive = true

    const load = (silent) => {
      loadBrandCatalogue(brandId, { silent })
        .then((list) => {
          if (!alive) return
          setRows(list)
          setLoading(false)
        })
        .catch((err) => {
          if (!alive) return
          setError(err?.message || String(err))
          setLoading(false)
        })
    }

    setLoading(getBrandCatalogue(brandId).length === 0)
    load(false)

    /* 全局写操作会 notify；合并 300ms 内的多次变更，避免批量操作时打爆接口。 */
    const unsubscribe = subscribeProducts(() => {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => load(true), 300)
    })

    return () => {
      alive = false
      clearTimeout(timer.current)
      unsubscribe()
    }
  }, [brandId])

  return { products: rows, loading, error }
}
