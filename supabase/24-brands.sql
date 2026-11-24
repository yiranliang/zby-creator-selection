-- ============================================================
-- 24-brands.sql · 集团化多品牌：品牌字典 + products.brand_id
-- Supabase Dashboard → SQL Editor → 整段粘贴 → Run（幂等，可重复执行）
--
-- 设计要点
-- ────────
-- · 品牌是**字典表**，不硬编码在前端：后台下拉、URL 校验、查单展示都读同一份。
-- · products.brand_id 是 text + 外键：需求要 text 字段，外键负责"写错品牌 /
--   删掉还有商品的品牌"在数据库层就失败，而不是靠前端自觉。
-- · **不做全量 UPDATE 回填**：`add column ... default 'sdms'` 只给新行提供默认值，
--   已有行由 Postgres 在加列时填默认值；库里混着的测试品牌由运营后续在后台
--   手动改。这里绝不执行 `update products set brand_id = 'sdms'`。
-- · **保留 ensure_category 触发器**：允许 BD 自由输入分类名
--   （ccb 的 Sweaters & Knits、ctg 的 All-Season Heels 都靠它建行）。
-- ============================================================

-- ── 1. 品牌字典 ─────────────────────────────────────────────
create table if not exists public.brands (
  id          text        primary key,           -- 'sdms' / 'fs' / 'ctg' …
  name        text        not null,              -- 展示名 'Saodimallsu'
  sort_order  integer     not null default 0,    -- 下拉框 / 品牌标签排序
  active      boolean     not null default true, -- 下线的品牌不出现在选择器
  created_at  timestamptz not null default now()
);

comment on table public.brands is
  '集团品牌字典。id 写进 products.brand_id 与 URL ?brand=；name 只用于展示。';

alter table public.brands enable row level security;

drop policy if exists brands_read on public.brands;
create policy brands_read
  on public.brands for select
  using (true);                                  -- 前台（含匿名红人）要读展示名

drop policy if exists brands_admin_write on public.brands;
create policy brands_admin_write
  on public.brands for all
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.brands to anon, authenticated;
grant insert, update, delete on public.brands to authenticated;

-- 最新品牌名单（9 个）。`on conflict do update` 让改名/排序可重复执行。
insert into public.brands (id, name, sort_order) values
  ('sdms', 'Saodimallsu', 0),
  ('fs',   'Fisoew',      1),
  ('ctg',  'Coutgo',      2),
  ('tkn',  'Tankaneo',    3),
  ('fy',   'Flowyair',    4),
  ('rct',  'Runcati',     5),
  ('hlm',  'Haloumoning', 6),
  ('wr',   'Wenrine',     7),
  ('ccb',  'Cicy Bell',   8)
on conflict (id) do update
  set name = excluded.name,
      sort_order = excluded.sort_order;

-- ── 2. products.brand_id ────────────────────────────────────
-- 一条语句完成：加列 + 默认值 + 非空。
-- 注意：这里**没有** `update ... set brand_id = 'sdms'`。加列时 Postgres 用默认值
-- 填充已有行（不做全表扫描），新行也拿默认值；被误归到 sdms 的杂牌商品由运营
-- 在后台用「按品牌筛选 → 批量改品牌」修正。
alter table public.products
  add column if not exists brand_id text not null default 'sdms';

-- 已有库：如果之前把列建成可空，这里补上默认值与非空（对 NULL 行填默认值）。
update public.products set brand_id = 'sdms' where brand_id is null;
alter table public.products alter column brand_id set default 'sdms';
alter table public.products alter column brand_id set not null;

-- 外键（幂等：先查约束再建）
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'products_brand_id_fkey'
  ) then
    alter table public.products
      add constraint products_brand_id_fkey
      foreign key (brand_id) references public.brands (id)
      on update cascade          -- 改品牌 id 的拼写，商品跟着走
      on delete restrict;        -- 还有商品挂着的品牌不允许删
  end if;
end $$;

comment on column public.products.brand_id is
  '所属品牌，指向 brands.id。货号(sku)全集团唯一，所以选款码不需要带品牌。';

-- ── 3. 查询索引 ─────────────────────────────────────────────
-- 前台按品牌取目录、后台按品牌筛列表、按品牌+分类算胶囊，都走这些索引。
create index if not exists products_brand_sort_idx
  on public.products (brand_id, sort_order);
create index if not exists products_brand_id_idx
  on public.products (brand_id, id);
create index if not exists products_brand_category_idx
  on public.products (brand_id, category);

-- ── 4. 上线后自检 ───────────────────────────────────────────
-- select id, name, sort_order from public.brands order by sort_order;
-- select brand_id, count(*) from public.products group by 1 order by 2 desc;
-- select count(*) as 没有品牌的商品 from public.products where brand_id is null;
--
-- 找出可能归错品牌的商品（货号里带别的品牌缩写时人工核对）：
-- select sku, name, brand_id from public.products
--  where brand_id = 'sdms' and sku !~* '^(S|C|F|T|H|W|R)'
--  order by sort_order limit 50;

-- ── 5. 回滚（仅应急）────────────────────────────────────────
-- alter table public.products drop constraint if exists products_brand_id_fkey;
-- drop index if exists products_brand_sort_idx;
-- drop index if exists products_brand_id_idx;
-- drop index if exists products_brand_category_idx;
-- alter table public.products drop column if exists brand_id;
-- drop table if exists public.brands;
