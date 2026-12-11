/**
 * 导入表格的三种形态 + 标题清洗 + 上新字段
 *   node scripts/test-import-sheet.mjs
 *
 * 覆盖：
 *   1. 4 列平铺（老表）
 *   2. 6 列平铺（DataWorks 导出：带图片/标题）
 *   3. 6 列透视/阶梯（Excel 透视表：每字段一行，向下继承）
 *   4. 标题清洗（品牌、人群词、末尾颜色、末尾尺码、长度）
 *   5. planImport 上新时写入 name / image / variantImages
 */

import { readSheet, detectLayout, findHeaderRow } from '../src/utils/asinsImportCore.js'
import { cleanProductName, MAX_NAME_LENGTH } from '../src/utils/importTitle.js'
import { planImport } from '../src/utils/bulkImport.js'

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

/* ── 1. 4 列平铺（老表） ── */
console.log('\n[1] 4 列平铺')
{
  const grid = [
    ['货号', 'asin', '颜色', '尺寸'],
    ['C8P408', 'B0H2YBWTK7', 'Coffee', 'L'],
    ['C8P408', 'B0H2YBWTK7', 'Coffee', 'L'],
  ]
  const parsed = readSheet(grid)
  check('识别为平铺', parsed.layout, 'tabular')
  check('两条记录都读出来（去重留给后面）', parsed.records.length, 2)
  check('没有图片时是空串；标题空则回填货号', [parsed.records[0].image, parsed.records[0].title], ['', 'C8P408'])
}

/* ── 2. 6 列平铺 ── */
console.log('\n[2] 6 列平铺（带图片/标题）')
{
  const grid = [
    ['货号', 'asin', '颜色', '尺寸', 'asin图片', 'asin标题'],
    ['C8P408', 'B0H2YBWTK7', 'Coffee', 'L', 'https://x.test/a.jpg', 'Title A'],
    ['C8P408', '', 'Coffee', 'M', 'https://x.test/b.jpg', 'Title A'],
  ]
  const parsed = readSheet(grid)
  check('识别为平铺', parsed.layout, 'tabular')
  check('图片读到了', parsed.records.map((r) => r.image), ['https://x.test/a.jpg', 'https://x.test/b.jpg'])
  check('标题读到了', parsed.records[0].title, 'Title A')
  check('空 ASIN 允许（变体先建、ASIN 后补）', parsed.records[1].asin, '')
}

/* ── 3. 6 列透视/阶梯 ── */
console.log('\n[3] 6 列透视（阶梯）')
{
  const grid = [
    ['', '', '', '', '', ''],
    ['', '', '', '', '', ''],
    ['货号', 'asin', '颜色', '尺寸', 'asin图片', 'asin标题'],
    ['C8P408', '', '', '', '', ''],
    ['', 'B0H2YBM1ZN', '', '', '', ''],
    ['', '', 'Burgundy', '', '', ''],
    ['', '', '', 'S', '', ''],
    ['', '', '', '', 'https://x.test/1.jpg', ''],
    ['', '', '', '', '', 'Some Title'],
    ['', 'B0H2YBWTK7', '', '', '', ''],
    ['', '', 'Coffee', '', '', ''],
    ['', '', '', 'L', '', ''],
    ['', '', '', '', 'https://x.test/2.jpg', ''],
    ['', '', '', '', '', 'Some Title'],
    ['(空白)', '(空白)', '(空白)', '(空白)', '(空白)', '(空白)'],
  ]
  check('表头在第 3 行', findHeaderRow(grid), 2)
  check('识别为阶梯', detectLayout(grid), 'staircase')

  const parsed = readSheet(grid)
  check('两条记录', parsed.records.length, 2)
  check('继承到的货号/颜色/尺码', parsed.records.map((r) => [r.sku, r.colour, r.size]), [
    ['C8P408', 'Burgundy', 'S'],
    ['C8P408', 'Coffee', 'L'],
  ])
  check('图片按行归属', parsed.records.map((r) => r.image), [
    'https://x.test/1.jpg',
    'https://x.test/2.jpg',
  ])
  check('标题按行归属', parsed.records[0].title, 'Some Title')
  check('透视表的 (空白) 行被丢掉', parsed.records.some((r) => r.sku === '(空白)'), false)
}

/* ── 4. 标题清洗 ── */
console.log('\n[4] 标题清洗')
{
  const colours = ['Pink', 'Bright Pink', 'Brick Red', 'Black']
  const sizes = ['S', 'M', 'L', 'XL']

  const long = cleanProductName(
    'Saodimallsu Womens Striped Zip Up Sweaters Mock Neck 2026 Fall Trendy Casual Long Sleeve Loose Fit Knit Cardigan Tops Pink',
    { colours, sizes },
  )
  check('去掉品牌词', long.stripped.includes('Saodimallsu'), true)
  check('去掉人群词', long.stripped.includes('Womens'), true)
  check('去掉末尾颜色', long.stripped.includes('Pink'), true)
  check('年份保留', long.name.includes('2026'), true)
  check('名字里不再有品牌/性别', /saodimallsu|womens/i.test(long.name), false)
  check('名字不以颜色结尾', /\sPink$/.test(long.name), false)

  const multi = cleanProductName('Nice Knit Cardigan Tops Brick Red', { colours, sizes })
  check('多词颜色整段剥掉', multi.name, 'Nice Knit Cardigan Tops')

  const sizeTail = cleanProductName('Nice Knit Cardigan Tops M', { colours, sizes })
  check('末尾尺码也剥掉', sizeTail.name, 'Nice Knit Cardigan Tops')

  const short = cleanProductName('Red Knit', { colours, sizes })
  check('剥完不足三个词时不硬剥', short.name, 'Red Knit')

  const noColour = cleanProductName('Oversized Tunic Sweaters Fall Pullover Outfits', { colours, sizes })
  check('没有颜色/品牌时原样保留', noColour.name, 'Oversized Tunic Sweaters Fall Pullover Outfits')
  check('没有可剥的东西时 stripped 为空', noColour.stripped, [])

  const longName = 'A '.repeat(120) + 'Black'
  const capped = cleanProductName(longName, { colours, sizes })
  check('超长名字被截断', capped.name.length <= MAX_NAME_LENGTH + 1, true)
}

/* ── 5. planImport：上新写入 name / image / variantImages ── */
console.log('\n[5] 上新字段')
{
  const grid = [
    ['货号', 'asin', '颜色', '尺寸', 'asin图片', 'asin标题'],
    ['NEW-01', 'B0000000N1', 'Camel', 'M', 'https://x.test/camel.jpg', 'Brand Womens Nice Knit Cardigan Camel'],
    ['NEW-01', 'B0000000N2', 'Cream', 'L', 'https://x.test/cream.jpg', 'Brand Womens Nice Knit Cardigan Cream'],
    ['NEW-01', 'B0000000N3', 'Cream', 'XL', 'https://x.test/cream2.jpg', 'Brand Womens Nice Knit Cardigan Cream'],
  ]
  const plan = planImport({
    grid,
    dbProducts: [],
    existingAsins: {},
    hideNew: true,
    brand: 'Brand',
  })
  const created = plan.create[0]
  check('商品名用清洗后的标题', created.name, 'Nice Knit Cardigan')
  check('主图用第一张颜色图', created.image, 'https://x.test/camel.jpg')
  check('颜色图按颜色写入', created.variantImages, {
    Colour: { Camel: 'https://x.test/camel.jpg', Cream: 'https://x.test/cream.jpg' },
  })
  check('同一颜色第二张图被记录', plan.details[0].multiImage, ['Cream'])
  check('标题只取第一条（同货号去重）', plan.details[0].title, 'Brand Womens Nice Knit Cardigan Camel')
}

/* ── 6. 已有商品：颜色对不上就跳过，不追加 ── */
console.log('\n[6] 已有商品严格匹配')
{
  const grid = [
    ['货号', 'asin', '颜色', '尺寸'],
    ['OLD-01', 'B0000000X1', 'Black', 'M'],
    ['OLD-01', 'B0000000X2', 'Bright Pink', 'M'],
  ]
  const plan = planImport({
    grid,
    dbProducts: [
      { id: 'p001', sku: 'OLD-01', name: 'x', specs: { Colour: ['Black'], Size: ['M'] } },
    ],
    existingAsins: { 'OLD-01': {} },
  })
  check('不新增颜色', plan.update.length, 0)
  check('对不上的颜色被报告', plan.unmatched.map((u) => u.variant), ['Bright Pink|M'])
  check('只写能对上的那个 ASIN', Object.keys(plan.asinWrites[0].variants), ['Black|M'])
}

/* ── summary ── */
console.log(`\n${'─'.repeat(44)}`)
console.log(`Passed ${passed}${failed ? `, failed ${failed}` : ''}`)
if (failed) process.exit(1)
