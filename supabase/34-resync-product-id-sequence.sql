-- 34-resync-product-id-sequence.sql
--
-- 背景：products.id 的默认值是 'p' || nextval(products_id_seq)。服务端脚本
-- 批量导入时用了显式 id（p994、p1000 …），序列没有跟着前进；之后再让数据库
-- 自动分配 id，就会撞上已存在的 pNNN，插一条报一次 duplicate key。
--
-- 前端 createProduct 现在自己按「缓存里最大 pNNN + 1」分配 id，不再依赖序列；
-- 这个脚本只是把序列也校准一次，避免其他入口（SQL、其他旧标签页）再撞。
--
-- 在 Supabase SQL Editor 里执行一次即可，可重复执行。

select setval(
  'public.products_id_seq',
  coalesce(
    (
      select max(substring(id from 2)::int)
      from public.products
      where id ~ '^p[0-9]+$'
    ),
    1
  ),
  true
);
