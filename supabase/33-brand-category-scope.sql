-- ============================================================
-- 品牌级分类 / 分组（brand_id）
-- Supabase Dashboard → SQL Editor → 粘贴 → Run
--
-- 为什么
-- ──────
-- categories / category_groups 原来是全局表（name 主键），
-- 于是 Fisoew 后台「设置」里看到的是 Saodimallsu 的分类，
-- 改一处所有品牌一起变。
--
-- 这个脚本：
--   1. 两张表加 brand_id，现有数据归 sdms；
--   2. 主键改成 (brand_id, name) —— 同名分类可在不同品牌共存；
--   3. products.category 外键改成 (brand_id, category) 复合外键；
--   4. ensure_category 触发器跟着写 brand_id；
--   5. 给每个品牌补一份它商品正在用的分类，保证外键能建上。
--
-- 幂等：可以重复执行。执行前建议先在 Supabase 做一次备份。
-- 回滚见文件末尾。
-- ============================================================

-- ── 1. 加列 + 回填 sdms ─────────────────────────────────────
alter table public.categories
  add column if not exists brand_id text references public.brands(id) on delete cascade;

update public.categories set brand_id = 'sdms' where brand_id is null;
alter table public.categories alter column brand_id set not null;

alter table public.category_groups
  add column if not exists brand_id text references public.brands(id) on delete cascade;

update public.category_groups set brand_id = 'sdms' where brand_id is null;
alter table public.category_groups alter column brand_id set not null;

-- ── 2. 拆掉所有指向 categories(name) 的单列外键 ──────────
-- products / product_categories 都依赖 categories_pkey；
-- 直接 drop pkey 会被它们挡住（2BP01），所以先把外键逐个删掉。
do $$
declare
  rec record;
begin
  for rec in
    select conrelid::regclass as tbl, conname
    from pg_constraint
    where contype = 'f'
      and confrelid = 'public.categories'::regclass
  loop
    execute format('alter table %s drop constraint %I', rec.tbl, rec.conname);
  end loop;
end $$;

-- ── 3. 主键 → (brand_id, name) ─────────────────────────────
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.categories'::regclass
      and conname = 'categories_pkey'
  ) then
    alter table public.categories drop constraint categories_pkey;
  end if;
end $$;

alter table public.categories add primary key (brand_id, name);
create index if not exists categories_brand_sort_idx on public.categories (brand_id, sort_order);

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.category_groups'::regclass
      and conname = 'category_groups_pkey'
  ) then
    alter table public.category_groups drop constraint category_groups_pkey;
  end if;
end $$;

alter table public.category_groups add primary key (brand_id, name);
create index if not exists category_groups_brand_sort_idx on public.category_groups (brand_id, sort_order);

-- ── 4. 每个品牌补齐自己商品在用的分类（外键前提）───────────
insert into public.categories (brand_id, name, sort_order)
select distinct
       p.brand_id,
       p.category,
       coalesce((select max(c.sort_order) + 1 from public.categories c where c.brand_id = p.brand_id), 0)
from public.products p
where p.category is not null
on conflict (brand_id, name) do nothing;

-- ── 5. 复合外键（只给 products）────────────────────────────
-- product_categories 没有 brand_id，且它的 category 只是"额外归属"的名字，
-- 这里不重建外键：避免为了它再加一列/改一堆写入逻辑。
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_category_brand_fkey'
  ) then
    alter table public.products
      add constraint products_category_brand_fkey
      foreign key (brand_id, category)
      references public.categories (brand_id, name)
      on update cascade;
  end if;
end $$;

-- ── 6. ensure_category：按商品品牌补分类 ──────────────────
create or replace function public.ensure_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.category is null or btrim(new.category) = '' then
    new.category := 'Uncategorised';
  else
    new.category := btrim(new.category);
  end if;

  insert into public.categories (brand_id, name, sort_order)
  values (
    new.brand_id,
    new.category,
    coalesce(
      (select max(c.sort_order) + 1 from public.categories c where c.brand_id = new.brand_id),
      0
    )
  )
  on conflict (brand_id, name) do nothing;

  return new;
end;
$$;

drop trigger if exists products_ensure_category on public.products;
create trigger products_ensure_category
  before insert or update of category on public.products
  for each row execute function public.ensure_category();

-- ── 7. 检查 ───────────────────────────────────────────────
-- select brand_id, count(*) from public.categories group by brand_id order by 1;
-- select brand_id, count(*) from public.category_groups group by brand_id order by 1;

-- ── 回滚（一般不需要）──────────────────────────────────────
-- alter table public.products drop constraint if exists products_category_brand_fkey;
-- alter table public.products add constraint products_category_fkey
--   foreign key (category) references public.categories (name) on update cascade;
-- alter table public.categories drop constraint categories_pkey;
-- alter table public.categories add primary key (name);
-- alter table public.categories drop column brand_id;
-- （category_groups 同理）
