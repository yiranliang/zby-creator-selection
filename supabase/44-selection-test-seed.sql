-- 44-selection-test-seed.sql
-- OPTIONAL demo row for CRM integration testing. Run after 43-selection-batches.sql.
-- It is real catalogue data (products C8P484 + C8P331) under the documented example
-- creator handle "chenxi01". Do not run this in production if you do not want a test row.
insert into public.selection_batches
  (code, username, kol_id, brand_id, selection_date, created_at, updated_at, items_total, items)
values
  (
    'zby-8.r39c,Dn.i8ShyxLgpf5l.1:2.1xikh5.ppLm6QI0',
    'chenxi01',
    null,
    'sdms',
    '2026-12-30',
    '2026-12-30T03:49:43.000Z',
    '2026-12-30T03:49:43.000Z',
    2,
    $json$[{"productId":"p855","sku":"C8P484","name":"Heart Skirt Sets Valentines 2 Piece Cardigan Sweater Set","brand":"Saodimallsu","quantity":2,"images":["https://m.media-amazon.com/images/I/61-D9-NePkL._AC_AIweblab1392912,T2_FMavif_SF659,879_PQ70_.jpg?aicid=detailPage-mediaBlock","https://m.media-amazon.com/images/W/BW_MEDIAX_AVIF_MEASUREMENT_1306696-T4/images/I/71LSQLRGEUL._AC_SY550_.jpg"],"thumbnail":"https://m.media-amazon.com/images/I/61-D9-NePkL._AC_AIweblab1392912,T2_FMavif_SF659,879_PQ70_.jpg?aicid=detailPage-mediaBlock","productUrl":"https://www.amazon.com/dp/B0HL8YZ7M9","specs":{"Colour":"Black","Size":"S"}},{"productId":"p596","sku":"C8P331","name":"Button Up Turtleneck Chunky Pullover","brand":"Saodimallsu","quantity":1,"images":["https://m.media-amazon.com/images/I/717N43qiMkL._AC_SY550_.jpg","https://m.media-amazon.com/images/I/71Lwu-1kw8L._AC_SY550_.jpg"],"thumbnail":"https://m.media-amazon.com/images/I/717N43qiMkL._AC_SY550_.jpg","productUrl":"https://www.amazon.com/dp/B0FC6F7RZ2","specs":{"Colour":"Brown","Size":"XL"}}]$json$::jsonb
  )
on conflict (code) do nothing;
