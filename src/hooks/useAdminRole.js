import { useEffect, useState } from 'react'
import { isConfigured, requireClient } from '../lib/supabase.js'
import { useAuth } from './useAuth.js'

/**
 * 当前后台账号的角色：`'owner'` | `'bd'`。
 *
 * owner 能进全品牌总览（/admin/products、/admin/periods），bd 只能进品牌控制台。
 * 这是**入口可见性**，不是安全边界 —— 真正的写权限仍由 RLS（is_admin）决定；
 * 需求明确说 BD 之间不做物理隔离，所以这里只做 UI 引导。
 *
 * 读不到（表没迁移 / 没登录）时按 `'bd'` 处理：宁可少给入口，也不能给错。
 */
export function useAdminRole() {
  const { user } = useAuth()
  const [role, setRole] = useState('bd')

  useEffect(() => {
    let alive = true
    if (!isConfigured || !user?.id) {
      setRole('bd')
      return () => {
        alive = false
      }
    }

    requireClient()
      .from('admin_users')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return
        if (error) {
          setRole('bd')
          return
        }
        setRole(data?.role === 'owner' ? 'owner' : 'bd')
      })

    return () => {
      alive = false
    }
  }, [user?.id])

  return role
}
