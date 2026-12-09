-- 36-scale-indexes.sql
--
-- 20 万 ASIN / 几万商品时的查询索引。可重复执行。
-- 目的：让「按品牌取商品」「按品牌计数」「按货号取 ASIN」「分类成员」都快。

-- 商品：按品牌 + 排序（商品库列表、前台目录）
create index if not exists products_brand_sort_idx
  on public.products (brand_id, sort_order, id);

-- 商品：按品牌 + 是否隐藏（品牌大厅的「前台 N 件」count）
create index if not exists products_brand_hidden_idx
  on public.products (brand_id, hidden);

-- 商品：按品牌 + 最近更新（品牌大厅的"更新时间"）
create index if not exists products_brand_updated_idx
  on public.products (brand_id, updated_at desc);

-- ASIN：主键 sku 已有；再给按货号前缀搜索留一条（可选的 text_pattern_ops）
create index if not exists asins_sku_pattern_idx
  on public.asins (sku text_pattern_ops);

-- 额外分类：按商品查、按分类查
create index if not exists product_categories_product_idx
  on public.product_categories (product_id);
create index if not exists product_categories_category_idx
  on public.product_categories (category);

-- 分类 / 分组：按品牌
create index if not exists categories_brand_idx
  on public.categories (brand_id, sort_order);
create index if not exists category_groups_brand_idx
  on public.category_groups (brand_id, sort_order);
