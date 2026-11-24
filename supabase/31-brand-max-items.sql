-- 31-brand-max-items.sql
-- 每个品牌可选「件数上限」；为空表示不限。
--
-- 规则（前台执行）：
--   · 全品牌视图（?brand=all 或不带参数）→ 不限制
--   · 单品牌 → 该品牌的 max_items
--   · 多品牌（?brand=sdms,ccb）→ 各品牌上限之和（跳过为空的）
--   · 全为空 → 不限
--
-- 幂等：重复执行安全。

alter table public.brands
  add column if not exists max_items integer;

comment on column public.brands.max_items is
  'Max units a creator may select from this brand. NULL = no limit. Summed across brands when the link includes several.';

-- 校验
-- select id, name, max_items from public.brands order by sort_order;
