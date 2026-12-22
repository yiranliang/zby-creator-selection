import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
await page.goto('http://localhost:5199/', { waitUntil: 'load', timeout: 90000 })
await page.waitForTimeout(2000)
const result = await page.evaluate(async () => {
  const store = await import('/src/store/productStore.js')
  const image = await import('/src/utils/variantImage.js')
  await store.loadProducts({ silent: true, light: true })
  const light = store.getProducts().find((p) => p.sku === 'C8P331')
  const lightHasVariant = Boolean(light?.variantImages?.Colour?.Green)
  await store.ensureCatalogue()
  const full = store.getProducts().find((p) => p.sku === 'C8P331')
  return {
    lightHasVariant,
    ensured: image.resolveProductImage(full, { Colour: 'Green', Size: 'S' }),
    main: full?.image,
    path: image.variantImageFor(full, { Colour: 'Green', Size: 'S' }),
  }
})
console.log('light had variant image:', result.lightHasVariant)
console.log('decode image uses variant:', result.ensured === result.path && result.ensured !== result.main)
console.log('resolved:', result.ensured.slice(0, 80))
await browser.close()
