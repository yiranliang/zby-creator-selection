-- 43-selection-batches.sql
-- Creator selection batches saved when a creator generates a code.
-- Run once in the Supabase SQL Editor. Safe to re-run.

create table if not exists public.selection_batches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  username text not null default '',
  kol_id text,
  brand_id text,
  selection_date date not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  items_total integer not null default 0,
  items jsonb not null default '[]'::jsonb,
  constraint selection_batches_code_len check (char_length(code) between 8 and 4096),
  constraint selection_batches_username_len check (char_length(username) <= 128),
  constraint selection_batches_items_array check (jsonb_typeof(items) = 'array'),
  constraint selection_batches_items_total check (
    items_total between 0 and 1000
    and items_total = jsonb_array_length(items)
  ),
  constraint selection_batches_date_matches_created check (
    selection_date = (created_at at time zone 'Asia/Shanghai')::date
  )
);

comment on table public.selection_batches is
  'Creator selection snapshots for the read-only CRM API. One row per generated selection code.';

create index if not exists selection_batches_username_date_idx
  on public.selection_batches (username, selection_date desc, created_at desc);

alter table public.selection_batches enable row level security;

-- The public storefront (anon key) may only append new batches. It cannot read,
-- update or delete rows. The CRM API reads with the server-side service key.
drop policy if exists selection_batches_insert_public on public.selection_batches;
create policy selection_batches_insert_public on public.selection_batches
  for insert
  to anon, authenticated
  with check (
    char_length(code) between 8 and 4096
    and char_length(username) <= 128
    and jsonb_typeof(items) = 'array'
    and items_total between 0 and 1000
    and items_total = jsonb_array_length(items)
    and selection_date = (created_at at time zone 'Asia/Shanghai')::date
  );

grant insert on public.selection_batches to anon, authenticated;
grant select on public.selection_batches to service_role;
