-- 35-product-links-brand.sql
--
-- 目的：让前台/后台能按品牌只读自己的上架状态，避免 20 万商品时
-- 每次页面加载都拉全量 product_links。
--
-- 在 Supabase SQL Editor 里执行一次；可重复执行。

create or replace view public.product_links
with (security_invoker = off) as
select
  p.id as product_id,
  p.brand_id as brand_id,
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
  ) as linked_variants
from public.products p
where p.sku is not null
  and p.sku <> '';

comment on view public.product_links is
  'Storefront listing hints: one ASIN per product, brand_id for scoping, and the set of variant keys that have a listing. Never exposes ASIN values beyond the first.';

grant select on public.product_links to anon, authenticated;
