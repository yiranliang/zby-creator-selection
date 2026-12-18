import { useEffect, useMemo, useRef, useState } from 'react'
import {
  loadCatalogueIndex,
  loadProductRows,
  getProducts,
  getCatalogueStatus,
  subscribeCatalogueStatus,
  subscribeProducts,
  invalidateProductRows,
} from '../store/productStore.js'

/**
 * 前台目录：**索引全量 + 内容分页**。
 *
 * 1200 件商品时，一次拉全量（含 variant_images）是几 MB 的下载。这里拆成两步：
 *
 *   · `index`  —— 只带"筛选用得到"的列（分类/标签/秒杀/specs/隐藏），用来算
 *                 分类计数、SALE 专区、搜索与排序；按品牌集合缓存。
 *   · `rows`   —— 当前这 60 件的**整行**（含图片），`Load more` 再拉下一页；
 *                 同样按品牌集合缓存，切回看过的品牌不重复下载。
 *
 * 返回的 `products` 与 `index` 语义一致（都是商品对象），所以页面的过滤/排序
 * 逻辑不用改；只有"要渲染的卡片"用 `rows`。
 *
 * @param {string[]} brands 空数组 = 全品牌
 */
export function useCatalogueIndex(brands = []) {
  const key = useMemo(
    () => (brands.length ? [...new Set(brands)].sort().join(',') : 'all'),
    [brands.join(',')],
  )
  const [index, setIndex] = useState(() => getProducts())
  const [loading, setLoading] = useState(index.length === 0)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    let timer = 0
    setLoading(true)
    setError(false)
    const load = (force = false) => {
      loadCatalogueIndex({ brands, force })
        .then((rows) => {
          if (!alive) return
          setIndex(rows)
          setLoading(false)
        })
        .catch(() => {
          if (!alive) return
          setError(true)
          setLoading(false)
        })
    }
    load()
    /* 后台编辑 / realtime 更新后，已打开的前台无需刷新即可看到新数据。 */
    const unsubscribe = subscribeProducts(() => {
      clearTimeout(timer)
      timer = setTimeout(() => load(true), 250)
    })
    return () => {
      alive = false
      clearTimeout(timer)
      unsubscribe()
    }
  }, [key])

  return { index, loading, error }
}

/**
 * 把"这一屏要显示的 id"补成整行。
 *
 * `ids` 由页面算好（筛选 + 排序 + 分页切片），这里只负责取内容并保持顺序。
 * 新增 id（Load more / 换分类）只补缺的那部分，已经在缓存里的不再请求。
 */
export function useProductRows(ids = []) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const wanted = useMemo(() => ids.map(String), [ids.join(',')])
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (!wanted.length) {
      setRows([])
      return undefined
    }
    let timer = 0
    const load = () => {
      setLoading(true)
      loadProductRows(wanted)
        .then((filled) => {
          if (!alive.current) return
          /* 按 wanted 的顺序排好；缺内容（比如刚好被删）就跳过。 */
          const byId = new Map(filled.map((product) => [String(product.id), product]))
          setRows(wanted.map((id) => byId.get(id)).filter(Boolean))
          setLoading(false)
        })
        .catch(() => {
          if (!alive.current) return
          setLoading(false)
        })
    }
    load()
    const unsubscribe = subscribeProducts(() => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        invalidateProductRows(wanted)
        load()
      }, 250)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [wanted.join(',')])

  return { rows, loading }
}

/** 目录状态（'idle' | 'loading' | 'ready' | 'error'）—— 骨架屏/错误提示用 */
export function useCatalogueStatusLite() {
  const [, force] = useState(0)
  useEffect(() => subscribeCatalogueStatus(() => force((n) => n + 1)), [])
  return getCatalogueStatus()
}
