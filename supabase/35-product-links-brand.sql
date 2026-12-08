-- 35-product-links-brand.sql
--
-- 目的：让前台/后台能按品牌只读自己的上架状态，避免 20 万商品时
-- 每次页面加载都拉全量 product_links。
--
-- 注意：CREATE OR REPLACE VIEW **不能改已有列的名字/顺序**，只能把新列
-- 追加在最后。所以 brand_id 放在 linked_variants 之后（前台按列名取值，
-- 顺序无关）。
--
-- 在 Supabase SQL Editor 里执行一次；可重复执行。

create or replace view public.product_links
with (security_invoker = off) as
select
  p.id as product_id,
  (
    select v.value
    from public.asins a
    cross join lateral json_each_text(a.variants) with ordinality
      as v(key, value, ord)
    where a.sku = p.sku
    order by v.ord
    limit 1
  ) as asin,
  (
    select coalesce(json_object_agg(v.key, true), '{}'::json)
    from public.asins a
    cross join lateral json_each_text(a.variants) as v(key, value)
    where a.sku = p.sku
      and coalesce(v.value, '') <> ''
  ) as linked_variants,
  p.brand_id as brand_id
from public.products p
where p.sku is not null
  and p.sku <> '';

comment on view public.product_links is
  'Storefront listing hints: one ASIN per product, variant keys with a listing, and brand_id for scoping. Never exposes ASIN values beyond the first.';

grant select on public.product_links to anon, authenticated;

-- 验证：应返回 4 列（product_id / asin / linked_variants / brand_id）
-- select * from public.product_links limit 1;
