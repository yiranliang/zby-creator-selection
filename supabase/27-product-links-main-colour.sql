-- 27-product-links-main-colour.sql
-- 「View on Amazon」链接改为指向**主图那个颜色**的 ASIN。
--
-- 现状（04-product-links.sql）：视图取「第一个变体」的 ASIN —— 也就是导入表里
-- 第一行的颜色。前台卡片显示的是主图（product.image），两者经常不是同一个颜色，
-- 于是点进亚马逊先看到的是另一个颜色，用户还要再点一次色块。
--
-- 这次只改**选哪一个 ASIN**，不新增暴露面：视图仍然只输出一个 ASIN（这是
-- 04 的核心约束，匿名红人只能拿到这一个链接，完整 asins 表依旧私有）。
--
-- 选法（按优先级）：
--   1. 主图能反查到颜色（variant_images.Colour 里某个 URL == products.image）
--      → 该颜色下**第一个**有 ASIN 的变体（按写入顺序）
--   2. 反查不到 → 退回 04 的行为：第一个变体
--
-- 幂等：create or replace view。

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
       and coalesce(v.value, '') <> ''
     order by
       /* ① 主图颜色的变体优先。主图颜色从 variant_images.Colour 反查：
             colour → url 的映射里，url 等于 products.image 的那个 key。 */
       case
         when exists (
           select 1
             from json_each(coalesce(p.variant_images::json -> 'Colour', '{}'::json)) img
            where img.value::text = p.image
              and v.key like (img.key || '|%')
         ) then 0
         else 1
       end,
       /* ② 同一颜色里按写入顺序取第一个（通常是第一个尺码）。 */
       v.ord
     limit 1
  ) as asin,
  /* 哪些「颜色|尺码」组合真的有 ASIN —— 与 04 完全一致，未改动。 */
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
  'One ASIN per product for the storefront "View on Amazon" link — prefers the '
  'ASIN of the colour shown as the main image, falls back to the first variant. '
  'Deliberately narrow: never add a second ASIN column here.';

-- 匿名可读（红人免登录看选款页）
grant select on public.product_links to anon, authenticated;

-- ── 验证 ────────────────────────────────────────────────────
-- 1) 该商品主图颜色与视图选中的 ASIN 应一致：
-- select p.sku, p.image,
--        (select key from json_each(coalesce(p.variant_images::json -> 'Colour','{}'::json))
--          where value::text = p.image limit 1) as main_colour,
--        pl.asin
--   from public.products p
--   join public.product_links pl on pl.product_id = p.id
--  where p.id = 'p020';
--
-- 2) 视图中仍然只有一列 ASIN（不要变多）：
-- select * from public.product_links limit 3;
