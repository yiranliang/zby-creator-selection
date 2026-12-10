-- 39 · 规格的稳定顺序
-- 选品码存的是"第几个颜色/尺码"。以前按显示数组取位置，后台一重排，
-- 老码就会指到另一个颜色。这里给每件商品记一份稳定顺序：
--   { "Colour": ["White", "Black"], "Size": ["S", "M"] }
-- 发码/解码都按它取位置；显示顺序可以随便拖，不影响码。
alter table public.products
  add column if not exists spec_order jsonb not null default '{}'::jsonb;
