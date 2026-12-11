-- 40 · 仅免费合作
-- BD 在查码页需要知道哪些货号只能做免费合作；只影响后台提醒与 ASIN 复制，
-- 不影响前台展示、选品码生成或解码。
alter table public.products
  add column if not exists free_only boolean not null default false;
