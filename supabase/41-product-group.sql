-- 41 · 商品直接归属分组
-- 分类下线：商品只属于一个分组，分组由 BD 在后台维护。
alter table public.products
  add column if not exists group_name text;

-- 现有商品：按原分类对应的分组落位；匹配不到保持空（只在 All 显示）。
update public.products p
set group_name = c.group_name
from public.categories c
where c.name = p.category
  and c.brand_id = p.brand_id
  and (p.group_name is null or p.group_name = '');
