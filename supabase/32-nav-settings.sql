-- 32-nav-settings.sql
-- 导航重构需要的两个 settings 键。**只新增数据行，不改表结构。**
--
-- ⚠️ 先不要执行。等确认后再跑。
--
-- 1) nav_tags          自定义标签是否出现在前台导航（JSON 数组，顺序即导航顺序）
--                      元素形状：{"name":"Coquette","show":true}
--                      读取方：后台设置弹窗 + 前台 SiteNav
-- 2) bestseller_limit  BEST SELLER 视图最多展示多少件（默认 20）

insert into public.settings (key, value)
values
  ('nav_tags', '[]'),
  ('bestseller_limit', '20')
on conflict (key) do nothing;

-- 校验（可选）
-- select key, value from public.settings where key in ('nav_tags','bestseller_limit');
