-- 29-brand-logos.sql
-- 把 9 个品牌的 Logo 指向仓库里的静态资源（public/brands/<id>.png）。
--
-- 为什么用站内路径而不是外链 CDN：这些 logo 是品牌资产，体积只有几 KB，
-- 放在 public/ 里由 Cloudflare 直接分发，比每次读外部 URL 快且不会挂。
-- 想换成自有 CDN 时，只要把这列改成完整 URL，前端不用动。
--
-- 幂等：重复执行安全。

update public.brands
   set logo_url = '/brands/' || id || '.png'
 where id in ('sdms', 'fs', 'ctg', 'tkn', 'fy', 'rct', 'hlm', 'wr', 'ccb');

-- 校验：应看到 9 行都有值
-- select id, name, logo_url from public.brands order by sort_order;
