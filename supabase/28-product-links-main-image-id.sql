-- 28-product-links-main-image-id.sql
-- 修 27：按「图片 ID」匹配主图颜色，而不是整串 URL 相等。
--
-- 为什么 27 没生效
-- ───────────────
-- 27 里用的是 `img.value::text = p.image`（整串 URL 相等）。实际数据里同一张
-- 图会有不同尺寸/格式后缀：
--   products.image        …/I/81fhxlf7bdL._AC_SY445_.jpg
--   variant_images.Colour …/I/81fhxlf7bdL._AC_SY445_SX342_QL70_FMwebp_.jpg
-- 两者字体部分相同、后缀不同 → 永远不相等，于是每一行都退回"第一个变体"。
--
-- 正确的做法是只比 Amazon 的图片 ID：`/I/` 之后、第一个 `.` 之前的片段。
-- 实测 446 件商品里，用图片 ID 匹配都能唯一命中一个颜色。
--
-- 仍然只暴露一个 ASIN（04 的安全约束不变），只是"选哪一个"更准。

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
       /* ① 主图那个颜色的变体优先。
             主图颜色 = variant_images 里"图片 ID 与 products.image 相同"的 key。 */
       case
         when exists (
           select 1
             from json_each(
               coalesce(
                 p.variant_images::json -> 'Colour',
                 p.variant_images::json -> 'Color',
                 '{}'::json
               )
             ) img
            where substring(img.value #>> '{}' from '/I/([^.\_]+)')
                = substring(p.image from '/I/([^.\_]+)')
              and split_part(v.key, '|', 1) = img.key
         ) then 0
         else 1
       end,
       /* ② 同一颜色里取第一个尺码（按写入顺序）。 */
       v.ord
     limit 1
  ) as asin,
  /* 哪些「颜色|尺码」真的有 ASIN —— 与 04 完全一致，未改动。 */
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
  'One ASIN per product for the storefront "View on Amazon" link — matches by '
  'Amazon image id so the link opens the colour shown on the card. Falls back to '
  'the first variant. Never add a second ASIN column here.';

grant select on public.product_links to anon, authenticated;

-- ── 验证（跑完执行，应看到「命中颜色」与 ASIN 属于同一颜色）────────────
-- select p.sku,
--        substring(p.image from '/I/([^._]+)') as main_image_id,
--        (select key
--           from json_each(coalesce(p.variant_images::json->'Colour',
--                                   p.variant_images::json->'Color','{}'::json)) img
--          where substring(img.value #>> '{}' from '/I/([^._]+)')
--              = substring(p.image from '/I/([^._]+)')
--          limit 1) as main_colour,
--        pl.asin
--   from public.products p
--   join public.product_links pl on pl.product_id = p.id
--  where p.sku in ('C8P422','M7D872','C8P407','C8P408');
