/**
 * 多品牌自检
 *   node scripts/test-brand.mjs
 *
 * 覆盖纯函数：URL 解析、品牌匹配、标签文案、URL 回写，以及导入时的品牌归属。
 * 不连数据库 —— `brands` 表的内容在这里用 `__setBrandsForTests` 注入。
 */

import {
  parseBrandParam,
  matchesBrand,
  filterByBrand,
  brandBadgeText,
  withBrandParam,
  normaliseBrandId,
} from '../src/utils/brand.js'
import { planImport } from '../src/utils/bulkImport.js'
import { productToRow, rowToProduct } from '../src/store/mapping.js'

let passed = 0
let failed = 0

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    console.log(`  ✗ ${label}`)
    console.log(`      expected: ${JSON.stringify(expected)}`)
    console.log(`      actual:   ${JSON.stringify(actual)}`)
  }
}

/* ── 1. ?brand= 解析 ── */
console.log('\n[1] URL 品牌参数')
{
  check('没有参数 = 全品牌', parseBrandParam(''), { ids: [], all: true, invalid: [], mixed: true })
  check('?brand=all = 全品牌', parseBrandParam('?brand=all').all, true)
  check('?brand=* = 全品牌', parseBrandParam('?brand=*').ids, [])
  check('单品牌', parseBrandParam('?brand=fs').ids, ['fs'])
  check('单品牌不算 mixed', parseBrandParam('?brand=fs').mixed, false)
  check('合并视图', parseBrandParam('?brand=sdms,fs').ids, ['sdms', 'fs'])
  check('大小写/空格/顺序归一', parseBrandParam('?brand=FS , Sdms').ids, ['fs', 'sdms'])
  check('重复值去重', parseBrandParam('?brand=fs,fs').ids, ['fs'])
  check('分号也算分隔符', parseBrandParam('?brand=fs;ctg').ids, ['fs', 'ctg'])
  check('未知品牌进入 invalid', parseBrandParam('?brand=fs,zzz', ['fs']).invalid, ['zzz'])
  check('未知品牌不影响已知品牌', parseBrandParam('?brand=fs,zzz', ['fs']).ids, ['fs'])
  check('全是未知品牌 → 退回全品牌', parseBrandParam('?brand=zzz', ['fs']).ids, [])
  check('传白名单时校验', parseBrandParam('?brand=zzz', ['fs', 'ctg']).invalid, ['zzz'])
  check('白名单内正常', parseBrandParam('?brand=ctg', ['fs', 'ctg']).ids, ['ctg'])
  check('其它参数不受影响', parseBrandParam('?tab=new&brand=fs').ids, ['fs'])
}

/* ── 2. 匹配 / 过滤 ── */
console.log('\n[2] 品牌匹配')
{
  const products = [
    { id: 'p1', brandId: 'fs' },
    { id: 'p2', brandId: 'sdms' },
    { id: 'p3', brandId: 'ctg' },
    { id: 'p4' },
  ]
  check('空 ids = 全通过', products.every((product) => matchesBrand(product, [])), true)
  check('命中', matchesBrand({ brandId: 'fs' }, ['fs', 'ctg']), true)
  check('不命中', matchesBrand({ brandId: 'sdms' }, ['fs']), false)
  check('没有品牌的商品不命中任何筛选', matchesBrand({}, ['fs']), false)
  check('过滤保序', filterByBrand(products, ['ctg', 'fs']).map((p) => p.id), ['p1', 'p3'])
  check('全品牌时返回副本', filterByBrand(products, []).length, 4)
}

/* ── 3. 标签文案 / URL 回写 ── */
console.log('\n[3] 标签与 URL')
{
  check('展示名转成小标', brandBadgeText('Cicy Bell'), 'CICY BELL')
  check('空名回退', brandBadgeText('', 'fs'), 'FS')
  check('id 归一', normaliseBrandId(' FS '), 'fs')

  const href = 'https://shop.example.com/?tab=new#top'
  check('写入品牌', withBrandParam(href, ['fs']), 'https://shop.example.com/?tab=new&brand=fs#top')
  check('多品牌', withBrandParam(href, ['fs', 'ctg']), 'https://shop.example.com/?tab=new&brand=fs%2Cctg#top')
  check('清空品牌', withBrandParam('https://a.test/?brand=fs', []), 'https://a.test/')
}

/* ── 4. 映射：brand_id ↔ brandId ── */
console.log('\n[4] 数据库映射')
{
  const product = rowToProduct({ id: 'p001', name: 'x', brand_id: 'fs' })
  check('读出来是 brandId', product.brandId, 'fs')
  check('写回去是 brand_id', productToRow({ ...product }).brand_id, 'fs')
  check(
    '没有品牌时不写这一列（交给数据库默认值）',
    'brand_id' in productToRow({ id: 'p002', name: 'y' }),
    false,
  )
}

/* ── 5. 导入：品牌列 / 弹窗品牌 / 未知品牌 ── */
console.log('\n[5] 导入品牌')
{
  const knownBrands = ['sdms', 'fs', 'ctg']

  const header = ['货号', 'asin', '颜色', '尺寸', 'asin图片', 'asin标题', '品牌']
  const withColumn = planImport({
    grid: [
      header,
      ['NEW-FS-01', 'B0BRAND001', 'Blue', 'M', '', 'Some Title', 'fs'],
    ],
    dbProducts: [],
    existingAsins: {},
    knownBrands,
    brandId: 'ctg',
  })
  check('表格第 7 列优先于弹窗', withColumn.create[0].brandId, 'fs')

  const withoutColumn = planImport({
    grid: [
      ['货号', 'asin', '颜色', '尺寸'],
      ['NEW-CT-01', 'B0BRAND002', 'Blue', 'M'],
    ],
    dbProducts: [],
    existingAsins: {},
    knownBrands,
    brandId: 'ctg',
  })
  check('没有品牌列时用弹窗选择的品牌', withoutColumn.create[0].brandId, 'ctg')

  const unknown = planImport({
    grid: [
      header,
      ['NEW-ZZ-01', 'B0BRAND003', 'Blue', 'M', '', '', 'zzz'],
    ],
    dbProducts: [],
    existingAsins: {},
    knownBrands,
    brandId: 'fs',
  })
  check('未知品牌被上报', unknown.unknownBrands, ['zzz'])

  const existing = planImport({
    grid: [
      header,
      ['OLD-01', 'B0BRAND004', 'Black', 'M', '', '', 'ctg'],
    ],
    dbProducts: [
      { id: 'p001', sku: 'OLD-01', name: 'x', specs: { Colour: ['Black'], Size: ['M'] } },
    ],
    existingAsins: {},
    knownBrands,
    brandId: 'fs',
  })
  check('已有商品不进 create（不会被改品牌）', existing.create.length, 0)
  check('已有商品只补 ASIN', Object.keys(existing.asinWrites[0].variants), ['Black|M'])
}

/* ── 6. 品牌锁定：表格写了别的品牌 → 拒绝整批 ── */
console.log('\n[6] 导入防错店铺')
{
  const header = ['货号', 'asin', '颜色', '尺寸', 'asin图片', 'asin标题', '品牌']
  const knownBrands = ['sdms', 'fs', 'ctg']

  const conflict = planImport({
    grid: [header, ['NEW-X-01', 'B0CONFL001', 'Blue', 'M', '', 'Title', 'ctg']],
    dbProducts: [],
    existingAsins: {},
    knownBrands,
    brandId: 'fs',
    brandLocked: true,
  })
  check('冲突被记录', conflict.brandConflicts.length, 1)
  check('冲突里的行', conflict.brandConflicts[0].sku, 'NEW-X-01')
  check('期望品牌是当前品牌', conflict.brandConflicts[0].expected, 'fs')
  check('商品仍按当前品牌建（不会写成别的品牌）', conflict.create[0].brandId, 'fs')

  const clean = planImport({
    grid: [header, ['NEW-X-02', 'B0CONFL002', 'Blue', 'M', '', 'Title', 'fs']],
    dbProducts: [],
    existingAsins: {},
    knownBrands,
    brandId: 'fs',
    brandLocked: true,
  })
  check('品牌一致时不报冲突', clean.brandConflicts.length, 0)

  const noColumn = planImport({
    grid: [
      ['货号', 'asin', '颜色', '尺寸'],
      ['NEW-X-03', 'B0CONFL003', 'Blue', 'M'],
    ],
    dbProducts: [],
    existingAsins: {},
    knownBrands,
    brandId: 'fs',
    brandLocked: true,
  })
  check('没有品牌列时不算冲突', noColumn.brandConflicts.length, 0)
  check('仍按当前品牌建', noColumn.create[0].brandId, 'fs')
}

/* ── summary ── */
console.log(`\n${'─'.repeat(44)}`)
console.log(`Passed ${passed}${failed ? `, failed ${failed}` : ''}`)
if (failed) process.exit(1)
