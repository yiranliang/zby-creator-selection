-- 37-product-links-light.sql
--
-- 前台只需要「这个商品有没有上架组合」时，不必把每个商品的完整变体 key 列表
-- 都传给浏览器（20 万商品 ≈ 140MB）。这里加一个计数列，列表页只读计数；
-- 打开详情时再按商品拉一次 linked_variants。
--
-- 注意：视图只能在末尾追加列，所以 linked_count 放在最后。
-- 在 Supabase SQL Editor 执行一次；可重复执行。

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
  p.brand_id as brand_id,
  (
    select count(*)
    from public.asins a
    cross join lateral json_each_text(a.variants) as v(key, value)
    where a.sku = p.sku
      and coalesce(v.value, '') <> ''
  ) as linked_count
from public.products p
where p.sku is not null
  and p.sku <> '';

grant select on public.product_links to anon, authenticated;
