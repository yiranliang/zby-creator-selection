-- 38-colour-glossary.sql
-- 中文颜色 → 英文颜色的词库（导入时用）。
-- 在 Supabase SQL Editor 执行一次；可重复执行。

create table if not exists public.colour_terms (
  zh text primary key,
  en text not null,
  created_at timestamptz not null default now()
);

comment on table public.colour_terms is
  'Chinese → English colour names used by the bulk importer (e.g. 黑色 → Black).';

create index if not exists colour_terms_en_idx on public.colour_terms (en);

alter table public.colour_terms enable row level security;

drop policy if exists colour_terms_admin_all on public.colour_terms;
create policy colour_terms_admin_all on public.colour_terms
  for all
  to authenticated
  using (true)
  with check (true);

grant select, insert, update, delete on public.colour_terms to authenticated;
