import assert from 'node:assert/strict'
import { onRequest } from '../functions/api/selections/[[path]].js'

const rows = [
  {
    code: 'zby-8.demo.one',
    kol_id: 'kol-42',
    username: 'luna',
    brand_id: 'sdms',
    selection_date: '2026-12-09',
    created_at: '2026-12-09T10:00:00.000Z',
    updated_at: '2026-12-09T10:00:00.000Z',
    items_total: 2,
    items: [
      { sku: 'A', name: 'Item A', brand: 'Saodimallsu', quantity: 1, images: ['https://i/a.jpg'], thumbnail: 'https://i/a.jpg', productUrl: '' },
      { sku: 'B', name: 'Item B', brand: 'Saodimallsu', quantity: 2, images: ['https://i/b.jpg'], thumbnail: 'https://i/b.jpg', productUrl: '' },
    ],
  },
  {
    code: 'zby-8.demo.two',
    kol_id: null,
    username: 'Luna', // stored lowercase by the client; mock remains tolerant
    selection_date: '2026-12-08',
    created_at: '2026-12-08T10:00:00.000Z',
    updated_at: '2026-12-08T10:00:00.000Z',
    items_total: 1,
    items: [],
  },
]

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SELECTIONS_API_TOKEN: 'test-token',
  SELECTIONS_RATE_LIMIT_PER_MINUTE: '1000',
}

const originalFetch = globalThis.fetch
let lastUrl = ''
let lastInit = null
globalThis.fetch = async (url, init) => {
  lastUrl = String(url)
  lastInit = init || {}
  const parsed = new URL(lastUrl)
  const params = parsed.searchParams
  if (params.get('select') === 'code,kol_id,username,selection_date,created_at,updated_at,items_total') {
    return new Response(JSON.stringify(rows.slice(0, 1)), {
      status: 200,
      headers: { 'content-type': 'application/json', 'content-range': '0-0/1' },
    })
  }
  const codeFilter = params.get('code') || ''
  if (codeFilter.startsWith('eq.')) {
    const code = decodeURIComponent(codeFilter.slice(3))
    const row = rows.find((entry) => entry.code === code)
    return new Response(JSON.stringify(row ? [row] : []), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (codeFilter.startsWith('in.')) {
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })
}

const request = (path, init = {}) => onRequest({
  request: new Request(`https://site.test${path}`, init),
  env,
  params: { path: new URL(path, 'https://site.test').pathname.replace(/^\/api\/selections\//, '').split('/') },
})

try {
  /* OPTIONS is open and advertises CORS */
  let res = await request('/api/selections/by-code', { method: 'OPTIONS' })
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS')

  /* auth */
  res = await request('/api/selections/by-code?code=zby-8.demo.one')
  assert.equal(res.status, 401)
  res = await request('/api/selections/by-code?code=zby-8.demo.one', { headers: { Authorization: 'Bearer wrong' } })
  assert.equal(res.status, 401)
  const auth = { Authorization: 'Bearer test-token' }
  res = await request('/api/selections/by-code?code=zby-8.demo.one', { headers: auth })
  assert.equal(res.status, 200)
  let body = await res.json()
  assert.equal(body.ok, true)
  assert.equal(body.selectionCode, 'zby-8.demo.one')
  assert.equal(body.kolId, 'kol-42')
  assert.equal(body.username, 'luna')
  assert.equal(body.itemsTotal, 2)
  assert.equal(body.items.length, 2)
  assert.equal(body.hasMore, false)
  assert.equal(lastInit.headers.apikey, 'service-key')

  /* item paging + cursor */
  res = await request('/api/selections/by-code?code=zby-8.demo.one&limit=1&offset=0', { headers: auth })
  body = await res.json()
  assert.equal(body.items.length, 1)
  assert.equal(body.items[0].sku, 'A')
  assert.equal(body.hasMore, true)
  assert.ok(body.nextCursor)
  const cursor = body.nextCursor

  res = await request(`/api/selections/by-code?code=zby-8.demo.one&limit=1&cursor=${encodeURIComponent(cursor)}`, { headers: auth })
  body = await res.json()
  assert.equal(body.items.length, 1)
  assert.equal(body.items[0].sku, 'B')
  assert.equal(body.hasMore, false)
  assert.equal(body.nextCursor, '')

  res = await request('/api/selections/by-code', { headers: auth })
  assert.equal(res.status, 400)

  /* batch */
  res = await request('/api/selections/batch', {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ codes: ['zby-8.demo.one', 'zby-8.demo.two', 'missing'], limit: 1 }),
  })
  assert.equal(res.status, 200)
  body = await res.json()
  assert.equal(body.selections.length, 2)
  assert.deepEqual(body.missingCodes, ['missing'])
  assert.equal(body.selections[0].hasMore, true)
  assert.ok(lastUrl.includes('/rest/v1/selection_batches?code='))

  /* by KOL */
  res = await request('/api/selections/by-kol?username=@Luna&from=2026-12-01&to=2026-12-15', { headers: auth })
  assert.equal(res.status, 200)
  body = await res.json()
  assert.equal(body.username, 'luna')
  assert.equal(body.batches.length, 1)
  assert.equal(body.batches[0].selectionCode, 'zby-8.demo.one')
  assert.equal(body.batches[0].itemsTotal, 2)
  assert.equal(lastUrl.includes('selection_date=gte.2026-12-01'), true)
  assert.equal(lastUrl.includes('selection_date=lte.2026-12-15'), true)

  res = await request('/api/selections/by-kol?username=luna&from=2026-12-15&to=2026-12-01', { headers: auth })
  assert.equal(res.status, 400)

  res = await request('/api/selections/unknown', { headers: auth })
  assert.equal(res.status, 404)
} finally {
  globalThis.fetch = originalFetch
}

console.log('selection API tests passed')
