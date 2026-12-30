# CRM 选款批次只读 API

**状态（2026-12-30）：接口代码已加入本仓库，但尚未推送/部署，数据库表还没有创建。**
先完成最后的「启用步骤」，接口才会在线上返回数据。

## 1. 现有 API 检查

- 选款网站原来没有服务端 API；后台 Lookup 是浏览器内调用 `decodeCode()`。
- 原来红人的历史记录只保存在其浏览器的 `localStorage`（`mako_selection_records`），服务端没有记录。
- 因此本次新增：
  - 红人生成选款码时，把选款快照写入 Supabase `selection_batches`；
  - 只读 CRM API（Cloudflare Pages Function）按 code / 红人+日期读取；
  - 没有全量导出接口，也没有写入/修改接口。
- 创作者提交快照使用 Supabase anon key 的 insert-only RLS，不使用 CRM API token；CRM token 只在服务端读取使用。

## 2. 选款码含义

**一个选款码 = 红人生成的一次选款批次**，不是每个红人一个码，也不是每个订单一个码。

- 同一红人不同日期/不同选款会生成不同 code；
- 同一码可能包含同一商品多个颜色/尺码，`itemsTotal` 是选中的行数（SKU/颜色/尺码组合数），不是去重后的款数；
- code 中包含生成时间（秒），所以同红人多次选款可区分；同一秒内同一购物车重复生成理论上可能得到相同 code（实际很少见）；
- 当前站点是新版匿名短码（v8），code 本身不带红人用户名；用户名从红人专属链接的 `?ref=` 取得，`kolId` 目前只有链接额外带 `kolId` / `kol_id` 时才存在；
- code 不绑定 CRM 订单号；CRM 用 code 或「红人 + 日期区间」来匹配寄样批次。

## 3. Endpoints

Base URL：`https://zby-creator-selection.pages.dev`

### GET `/api/selections/by-code`

查询一个选款码，返回完整批次和当前页款式。

Query：

| 参数 | 必填 | 说明 |
|---|---|---|
| `code` | 是 | 选款码 |
| `limit` | 否 | 每页款式数，默认 20，最大 100 |
| `offset` | 否 | 款式偏移，默认 0 |
| `cursor` | 否 | 上一页返回的 `nextCursor`；与 offset 二选一 |

响应包含：`selectionCode`, `kolId`, `username`, `selectionDate`, `createdAt`, `updatedAt`, `itemsTotal`, `items`, `total`, `limit`, `offset`, `hasMore`, `nextCursor`。

### POST `/api/selections/batch`

一次查多个选款码，最多 100 个；每个批次的 `items` 分页规则与 by-code 相同。

Body：

```json
{
  "codes": ["选款码1", "选款码2"],
  "limit": 20,
  "offset": 0
}
```

响应：

```json
{
  "ok": true,
  "selections": [ /* 与 by-code 相同的批次对象 */ ],
  "missingCodes": ["不存在的选款码"]
}
```

### GET `/api/selections/by-kol`

按红人用户名和日期区间（含首尾）查批次列表。

Query：

| 参数 | 必填 | 说明 |
|---|---|---|
| `username` | 是 | 红人用户名；大小写不敏感，自动去掉开头的 `@` |
| `from` | 是 | `YYYY-MM-DD` |
| `to` | 是 | `YYYY-MM-DD`，与 from 包含首尾 |
| `limit` | 否 | 每页批次数，默认 50，最大 100 |
| `offset` / `cursor` | 否 | 批次数分页 |

响应中的每批只含元信息，不含 `items`，款式列表请用该批的 `selectionCode` 调 by-code 或 batch：

```json
{
  "ok": true,
  "username": "chenxi01",
  "from": "2026-12-01",
  "to": "2026-12-31",
  "batches": [
    {
      "selectionCode": "zby-8...",
      "kolId": null,
      "username": "chenxi01",
      "selectionDate": "2026-12-30",
      "createdAt": "2026-12-30T03:48:45.000Z",
      "updatedAt": "2026-12-30T03:48:45.000Z",
      "itemsTotal": 2
    }
  ],
  "limit": 50,
  "offset": 0,
  "total": 1,
  "hasMore": false,
  "nextCursor": ""
}
```

## 4. 鉴权

CRM 请求使用 **只读 API Token**，放在服务端请求头：

```http
Authorization: Bearer <SELECTIONS_API_TOKEN>
```

也支持 `X-API-Key: <token>`。

- 生成一个随机 token：

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

- Cloudflare Pages 项目 → Settings → Environment variables，添加：

| 变量 | 说明 |
|---|---|
| `SUPABASE_URL` | Supabase 项目 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | 仅服务端使用，绝不能进前端或 Git；**标记为 Secret** |
| `SELECTIONS_API_TOKEN` | CRM 调用用 token；**标记为 Secret** |
| `SELECTIONS_API_TOKENS` | 可选，多个 token 用逗号分隔（轮换/多客户端） |
| `SELECTIONS_ALLOWED_ORIGIN` | 可选，CORS 允许来源；默认 `*`。CRM 服务端调用不受 CORS 影响 |
| `SELECTIONS_RATE_LIMIT_PER_MINUTE` | 可选，应用层每分钟请求数，默认 120 |

token 只拥有本 API 的只读范围；仓库中没有 CRM 的写接口。不要把 token 写进浏览器 JavaScript。

## 5. 频率、数量和带宽

- 应用层默认每 IP 每分钟 120 次（按 Cloudflare 实例内存近似限流）；严格的全局限流建议在 Cloudflare WAF / Rate Limiting 另配 60 req/min/token；
- `batch` 最多 100 个 code；
- `by-code`/`batch` 每批 items 默认 20，最大 100；`by-kol` 每页批次默认 50，最大 100；
- 响应 body 上限 64 KB；超过 `SELECTIONS_RATE_LIMIT_PER_MINUTE` 返回 429 + `Retry-After`；
- 图片不进 API 代理：只返回 URL，图片带宽由 Amazon/CDN 承担，API 只返回很小的 JSON；
- 当前未实现 IP 白名单；可用 Cloudflare WAF / Access 规则额外限制来源；
- CORS 默认 `*`，可通过 `SELECTIONS_ALLOWED_ORIGIN` 限制。

## 6. 字段来源与缺口

| 字段 | 是否存在 | 来源 / 说明 |
|---|---|---|
| `selectionCode` | 有 | code |
| `kolId` | 条件有 | 只有红人链接带 `?kolId=` / `?kol_id=` / `?influencerId=` 才写；普通 `?ref=` 链接没有，返回 `null` |
| `username` | 有 | `?ref=` 去掉 `@` 并转小写；未带 ref 时为 `guest` |
| `selectionDate` | 有 | 按 code 时间戳的北京时间（Asia/Shanghai）日期 |
| `createdAt` | 有 | code 时间戳 |
| `updatedAt` | 有 | 批次不可变；目前等于 `createdAt` |
| `itemsTotal` | 有 | 选中行数（颜色/尺码组合），不是去重款数 |
| `items[].sku/name/quantity` | 有 | 商品快照 |
| `items[].brand` | 有 | 品牌名称；无品牌 id 时为空 |
| `items[].images` | 有限 | 当前站点每个商品只有主图 + 选中的颜色图，通常 1–2 张；**没有多图画廊数据** |
| `items[].thumbnail` | 有（可能空） | 第一张可用图 |
| `items[].productUrl` | 条件有 | 优先亚马逊商品页；没有链接时为空字符串；通常是商品级 Amazon URL |
| `items[].specs` | 有（额外） | 颜色/尺码等选中规格 |
| 订单号 / 寄样日期 | **没有** | 选款网站不知道 CRM 订单和寄样日期 |

图片 URL 是当前库里保存的 Amazon/CDN URL，不需要本站登录；本站不代理/缓存图片。URL 是否长期有效由 Amazon/CDN 决定，API 没有刷新机制，CRM 可自行缓存。

## 7. 启用步骤

1. 在 Supabase SQL Editor 执行：

```text
supabase/43-selection-batches.sql
```

2. 可选：执行测试批次 SQL（真实商品 C8P484 + C8P331，示例红人 `chenxi01`）：

```text
supabase/44-selection-test-seed.sql
```

或执行：

```powershell
node scripts/seed-selection-batch.mjs --username=chenxi01 --kol-id=你的红人ID
```

3. 在 Cloudflare Pages 配置上面列出的环境变量。
4. 推送并部署本仓库（函数目录 `functions/` 会被 Cloudflare Pages 自动部署）。
5. 用 curl 验证。

## 8. curl 示例

```bash
export SELECTIONS_API_TOKEN="<你的 token>"

curl --get \
  -H "Authorization: Bearer $SELECTIONS_API_TOKEN" \
  --data-urlencode "code=zby-8.r39c,Dn.i8ShyxLgpf5l.1:2.1xikh5.ppLm6QI0" \
  --data-urlencode "limit=20" \
  --data-urlencode "offset=0" \
  "https://zby-creator-selection.pages.dev/api/selections/by-code"
```

```bash
curl -X POST \
  -H "Authorization: Bearer $SELECTIONS_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"codes":["zby-8.r39c,Dn.i8ShyxLgpf5l.1:2.1xikh5.ppLm6QI0"],"limit":20}' \
  "https://zby-creator-selection.pages.dev/api/selections/batch"
```

```bash
curl --get \
  -H "Authorization: Bearer $SELECTIONS_API_TOKEN" \
  --data-urlencode "username=chenxi01" \
  --data-urlencode "from=2026-12-01" \
  --data-urlencode "to=2026-12-31" \
  "https://zby-creator-selection.pages.dev/api/selections/by-kol"
```

## 9. 完整返回样例

以下测试批次来自真实商品数据，code 为 `zby-8.r39c,Dn.i8ShyxLgpf5l.1:2.1xikh5.ppLm6QI0`，明细也保存在 `scripts/fixtures/selection-test-batch.json`。

```json
{
  "ok": true,
  "selectionCode": "zby-8.r39c,Dn.i8ShyxLgpf5l.1:2.1xikh5.ppLm6QI0",
  "kolId": null,
  "username": "chenxi01",
  "selectionDate": "2026-12-30",
  "createdAt": "2026-12-30T03:48:45.000Z",
  "updatedAt": "2026-12-30T03:48:45.000Z",
  "itemsTotal": 2,
  "items": [
    {
      "productId": "p855",
      "sku": "C8P484",
      "name": "Heart Skirt Sets Valentines 2 Piece Cardigan Sweater Set",
      "brand": "Saodimallsu",
      "quantity": 2,
      "images": [
        "https://m.media-amazon.com/images/I/61-D9-NePkL._AC_AIweblab1392912,T2_FMavif_SF659,879_PQ70_.jpg?aicid=detailPage-mediaBlock",
        "https://m.media-amazon.com/images/W/BW_MEDIAX_AVIF_MEASUREMENT_1306696-T4/images/I/71LSQLRGEUL._AC_SY550_.jpg"
      ],
      "thumbnail": "https://m.media-amazon.com/images/I/61-D9-NePkL._AC_AIweblab1392912,T2_FMavif_SF659,879_PQ70_.jpg?aicid=detailPage-mediaBlock",
      "productUrl": "https://www.amazon.com/dp/B0HL8YZ7M9",
      "specs": {"Colour": "Black", "Size": "S"}
    },
    {
      "productId": "p596",
      "sku": "C8P331",
      "name": "Button Up Turtleneck Chunky Pullover",
      "brand": "Saodimallsu",
      "quantity": 1,
      "images": [
        "https://m.media-amazon.com/images/I/717N43qiMkL._AC_SY550_.jpg",
        "https://m.media-amazon.com/images/I/71Lwu-1kw8L._AC_SY550_.jpg"
      ],
      "thumbnail": "https://m.media-amazon.com/images/I/717N43qiMkL._AC_SY550_.jpg",
      "productUrl": "https://www.amazon.com/dp/B0FC6F7RZ2",
      "specs": {"Colour": "Brown", "Size": "XL"}
    }
  ],
  "total": 2,
  "limit": 20,
  "offset": 0,
  "hasMore": false,
  "nextCursor": ""
}
```
