-- Stable variant identity for selection codes.
-- Each product keeps a JSON map: canonical variant key -> 6-char base62 token.
-- The edition is additive; products without the column still work via the
-- deterministic hash fallback in src/utils/variantIdentity.js.
alter table public.products
  add column if not exists variant_ids jsonb not null default '{}'::jsonb;

comment on column public.products.variant_ids is
  'Stable token per Colour/Size variant; used by selection codes so deleting one colour never shifts another.';
