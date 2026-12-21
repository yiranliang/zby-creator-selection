import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  loadCategoryGroupsForBrand,
  getCategories,
  getCategoryGroups,
  getCategoryGroupList,
  subscribeCategories,
} from '../utils/categoryStore.js'

/**
 * Subscribe a component to the category list.
 * Re-renders when the admin adds, renames or removes a category.
 */
export function useCategories() {
  return useSyncExternalStore(subscribeCategories, getCategories, getCategories)
}

/**
 * name → 一级分组（设置里配过的那些）。
 *
 * 用 state 而不是 useSyncExternalStore：getCategoryGroups() 每次都返回新对象，
 * 直接当快照会让 React 认为"永远变了"。
 */
export function useCategoryGroups() {
  const [groups, setGroups] = useState(() => getCategoryGroups())

  useEffect(() => {
    const update = () => setGroups(getCategoryGroups())
    update()
    return subscribeCategories(update)
  }, [])

  return groups
}

/** 一级分组列表（顺序即前台菜单顺序）。 */
export function useCategoryGroupList() {
  const [list, setList] = useState(() => getCategoryGroupList())

  useEffect(() => {
    const update = () => setList(getCategoryGroupList())
    update()
    return subscribeCategories(update)
  }, [])

  return list
}


/**
 * 某个品牌的分类列表（后台全品牌视图里编辑某商品时使用）。
 * 没有品牌时返回空数组；全品牌分类由调用方改用 useCategoryGroupList()。
 */
export function useBrandCategoryGroups(brandId) {
  const id = String(brandId || '').trim()
  const [list, setList] = useState([])
  const [loading, setLoading] = useState(Boolean(id))

  useEffect(() => {
    const brand = String(brandId || '').trim()
    if (!brand) {
      setList([])
      setLoading(false)
      return undefined
    }
    let alive = true
    setLoading(true)
    const load = () => {
      loadCategoryGroupsForBrand(brand).then((rows) => {
        if (!alive) return
        setList(rows)
        setLoading(false)
      })
    }
    load()
    const unsubscribe = subscribeCategories(load)
    return () => {
      alive = false
      unsubscribe()
    }
  }, [id])

  return { list, loading }
}
