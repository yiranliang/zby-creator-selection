-- 26-brand-sort-role-logo.sql
-- 品牌独立排序 + 后台角色 + 品牌 Logo
--
-- 三件事，全部幂等：
--   1. products.brand_sort —— 品牌内拖拽只改这一列，全集团总览仍按 sort_order
--   2. admin_users.role    —— 'owner' 可进全品牌总览；'bd' 只能进品牌控制台
--   3. brands.logo_url     —— 品牌大厅的 Logo，空字符串时前端降级成纯文字
--
-- 不重建任何表，不动已有数据语义。

-- ── 1. 品牌内排序 ───────────────────────────────────────────
alter table public.products
  add column if not exists brand_sort integer not null default 0;

comment on column public.products.brand_sort is
  '品牌内的排序号（只在品牌控制台内拖拽时写）。全品牌总览仍用 sort_order。';

-- 回填：让每个品牌的初始顺序等于现在的全局顺序（只填 0 的行）
update public.products p
   set brand_sort = p.sort_order
 where p.brand_sort = 0
   and p.sort_order <> 0;

create index if not exists products_brand_sort_order_idx
  on public.products (brand_id, brand_sort, id);

-- ── 2. 后台角色 ─────────────────────────────────────────────
alter table public.admin_users
  add column if not exists role text not null default 'bd';

comment on column public.admin_users.role is
  'owner = 可进全品牌总览；bd = 只能进品牌控制台。默认 bd。';

-- 现有账号设为 owner（按邮箱匹配，找不到就什么也不做）
update public.admin_users
   set role = 'owner'
 where lower(email) = 'stella@saodimallsu.com';

-- 校验
-- select email, role from public.admin_users order by role, email;

-- ── 3. 品牌 Logo ────────────────────────────────────────────
alter table public.brands
  add column if not exists logo_url text not null default '';

comment on column public.brands.logo_url is
  '品牌 Logo 图片 URL；空字符串时大厅降级成纯文字名称。';
