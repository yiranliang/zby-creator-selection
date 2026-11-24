-- 25-brand-backfill-sdms.sql
-- 把「前台可见」的商品统一归到 sdms（Saodimallsu）。
--
-- 为什么只改 hidden = false 的行：
--   删除掉的行已经不在表里；剩下的隐藏行（如果有）可能是别的品牌的测试数据，
--   留给运营在后台「按品牌筛选」逐条核对，不在这里一刀切。
--
-- 幂等：重复执行安全（`is distinct from` 只碰真正需要改的行）。

update public.products
   set brand_id = 'sdms'
 where hidden = false
   and brand_id is distinct from 'sdms';

-- 如果确认隐藏行也全部属于 sdms，再单独执行这一句（默认不执行）：
-- update public.products set brand_id = 'sdms' where hidden = true and brand_id is distinct from 'sdms';

-- 自检：前台商品数应为 446，且全部是 sdms。
select
  count(*) filter (where hidden = false)                     as 前台商品,
  count(*) filter (where hidden = false and brand_id = 'sdms') as 其中sdms,
  count(*) filter (where hidden = false and brand_id <> 'sdms') as 其他品牌,
  count(*)                                                   as 全表行数
from public.products;

-- 还有别的品牌挂着的话，逐条看一眼再决定：
-- select sku, name, brand_id, hidden from public.products
--  where brand_id <> 'sdms' order by hidden, sku;
