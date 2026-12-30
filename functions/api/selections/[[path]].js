/**
 * Read-only CRM API for creator selection batches.
 * Cloudflare Pages Function — catch-all under /api/selections/*.
 *
 * Endpoints:
 *   GET  /api/selections/by-code?code=...&limit=&offset=|cursor=
 *   POST /api/selections/batch         { codes:[...], limit?, offset?|cursor? }
 *   GET  /api/selections/by-kol?username=...&from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Auth: Authorization: Bearer <SELECTIONS_API_TOKEN> (or X-API-Key).
 * Reads use Supabase service-role credentials, server-side only.
 */

const MAX_CODES_PER_BATCH = 100
const MAX_ITEMS_PER_PAGE = 100
const MAX_BATCHES_PER_PAGE = 100
const DEFAULT_ITEMS_PER_PAGE = 20
const DEFAULT_BATCHES_PER_PAGE = 50
const MAX_BODY_BYTES = 64 * 1024
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const rateBuckets = new Map()

function corsHeaders(env, request) {
  const configured = String(env.SELECTIONS_ALLOWED_ORIGIN || '').trim()
  const origin = configured && configured !== '*' && request
    ? request.headers.get('origin') || configured
    : configured || '*'
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-API-Key',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function json(data, status, env, request, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(env, request),
      ...extraHeaders,
    },
  })
}

function fail(error, status, env, request) {
  return json({ ok: false, error }, status, env, request)
}

function normaliseUsername(value) {
  return String(value ?? '').trim().replace(/^@+/, '').toLowerCase()
}

function safeEqual(a, b) {
  const left = String(a ?? '')
  const right = String(b ?? '')
  if (!left || left.length !== right.length) return false
  let out = 0
  for (let i = 0; i < left.length; i += 1) out |= left.charCodeAt(i) ^ right.charCodeAt(i)
  return out === 0
}

function configuredTokens(env) {
  const values = [
    env.SELECTIONS_API_TOKEN,
    ...(String(env.SELECTIONS_API_TOKENS || '').split(',') || []),
  ]
  return values.map((value) => String(value || '').trim()).filter(Boolean)
}

function requestToken(request) {
  const authorization = String(request.headers.get('authorization') || '')
  const bearer = authorization.match(/^Bearer\s+(.+)$/i)
  if (bearer) return bearer[1].trim()
  return String(request.headers.get('x-api-key') || '').trim()
}

function checkRateLimit(request, env) {
  const limit = Math.max(1, Number(env.SELECTIONS_RATE_LIMIT_PER_MINUTE) || 120)
  const key = request.headers.get('cf-connecting-ip') || 'global'
  const now = Date.now()
  const current = rateBuckets.get(key)
  if (!current || now - current.start >= 60_000) {
    rateBuckets.set(key, { start: now, count: 1 })
    return { ok: true, limit }
  }
  current.count += 1
  if (current.count > limit) return { ok: false, limit, retryAfter: 60 - Math.floor((now - current.start) / 1000) }
  return { ok: true, limit }
}

function base64UrlEncode(text) {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlDecode(text) {
  const padded = String(text || '').replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(text || '').length / 4) * 4, '=')
  return atob(padded)
}

function encodeCursor(offset) {
  return base64UrlEncode(`offset:${offset}`)
}

function decodeCursor(cursor) {
  try {
    const raw = base64UrlDecode(cursor)
    const match = /^offset:(\d+)$/.exec(raw)
    return match ? Number(match[1]) : null
  } catch {
    return null
  }
}

function parsePaging(source, { defaultLimit, maxLimit }) {
  const read = (key) => (typeof source?.get === 'function' ? source.get(key) : source?.[key])
  const rawLimit = read('limit')
  const rawOffset = read('offset')
  const rawCursor = read('cursor')
  let limit = defaultLimit
  if (rawLimit !== null && rawLimit !== undefined && rawLimit !== '') {
    limit = Number(rawLimit)
    if (!Number.isFinite(limit) || limit < 1 || !Number.isInteger(limit)) return { error: 'invalid_limit' }
    limit = Math.min(limit, maxLimit)
  }
  let offset = 0
  if (rawCursor !== null && rawCursor !== undefined && rawCursor !== '') {
    const decoded = decodeCursor(rawCursor)
    if (decoded === null) return { error: 'invalid_cursor' }
    offset = decoded
  } else if (rawOffset !== null && rawOffset !== undefined && rawOffset !== '') {
    offset = Number(rawOffset)
    if (!Number.isFinite(offset) || offset < 0 || !Number.isInteger(offset)) return { error: 'invalid_offset' }
  }
  return { limit, offset }
}

function pageItems(items, { limit, offset }) {
  const source = Array.isArray(items) ? items : []
  const total = source.length
  const page = source.slice(offset, offset + limit)
  const hasMore = offset + limit < total
  return {
    items: page,
    total,
    limit,
    offset,
    hasMore,
    nextCursor: hasMore ? encodeCursor(offset + limit) : '',
  }
}

function batchFromRow(row, paging) {
  const page = pageItems(row.items, paging)
  return {
    selectionCode: row.code,
    kolId: row.kol_id || null,
    username: row.username || '',
    selectionDate: row.selection_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    itemsTotal: row.items_total,
    items: page.items,
    total: page.total,
    limit: page.limit,
    offset: page.offset,
    hasMore: page.hasMore,
    nextCursor: page.nextCursor,
  }
}

function batchListRow(row) {
  return {
    selectionCode: row.code,
    kolId: row.kol_id || null,
    username: row.username || '',
    selectionDate: row.selection_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    itemsTotal: row.items_total,
  }
}

function supabaseConfig(env) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || '').trim()
  if (!url || !key) return null
  return { url, key }
}

async function rest(env, path, { method = 'GET', body, headers = {} } = {}) {
  const config = supabaseConfig(env)
  if (!config) {
    const error = new Error('supabase_not_configured')
    error.code = 'supabase_not_configured'
    throw error
  }
  const response = await fetch(`${config.url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      Accept: 'application/json',
      ...headers,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  let data = null
  const text = await response.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!response.ok) {
    const error = new Error('supabase_request_failed')
    error.code = 'supabase_request_failed'
    error.status = response.status
    throw error
  }
  return { data, headers: response.headers }
}

async function handleByCode(request, env, url) {
  const code = String(url.searchParams.get('code') || '').trim()
  if (!code) return fail('missing_code', 400, env, request)
  if (code.length > 4096) return fail('code_too_long', 400, env, request)
  const paging = parsePaging(url.searchParams, {
    defaultLimit: DEFAULT_ITEMS_PER_PAGE,
    maxLimit: MAX_ITEMS_PER_PAGE,
  })
  if (paging.error) return fail(paging.error, 400, env, request)
  const { data } = await rest(env, `selection_batches?code=eq.${encodeURIComponent(code)}&select=*&limit=1`)
  const row = Array.isArray(data) ? data[0] : null
  if (!row) return fail('selection_not_found', 404, env, request)
  return json({ ok: true, ...batchFromRow(row, paging) }, 200, env, request)
}

async function handleBatch(request, env) {
  let raw
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return fail('body_too_large', 413, env, request)
    raw = JSON.parse(text)
  } catch {
    return fail('invalid_json', 400, env, request)
  }
  if (!raw || !Array.isArray(raw.codes)) return fail('codes_must_be_array', 400, env, request)
  const codes = [...new Set(raw.codes.map((value) => String(value || '').trim()).filter(Boolean))]
  if (!codes.length) return fail('codes_required', 400, env, request)
  if (codes.length > MAX_CODES_PER_BATCH) return fail('too_many_codes', 400, env, request)
  if (codes.some((code) => code.length > 4096)) return fail('code_too_long', 400, env, request)
  const paging = parsePaging(raw, { defaultLimit: DEFAULT_ITEMS_PER_PAGE, maxLimit: MAX_ITEMS_PER_PAGE })
  if (paging.error) return fail(paging.error, 400, env, request)

  const inFilter = `in.(${codes.map((code) => `"${code.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`
  const { data } = await rest(env, `selection_batches?code=${encodeURIComponent(inFilter)}&select=*`)
  const rows = Array.isArray(data) ? data : []
  const byCode = new Map(rows.map((row) => [String(row.code), row]))
  const selections = []
  const missingCodes = []
  for (const code of codes) {
    const row = byCode.get(code)
    if (row) selections.push(batchFromRow(row, paging))
    else missingCodes.push(code)
  }
  return json({ ok: true, selections, missingCodes }, 200, env, request)
}

async function handleByKol(request, env, url) {
  const username = normaliseUsername(url.searchParams.get('username'))
  if (!username) return fail('missing_username', 400, env, request)
  const from = String(url.searchParams.get('from') || '').trim()
  const to = String(url.searchParams.get('to') || '').trim()
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return fail('invalid_date_range', 400, env, request)
  }
  const paging = parsePaging(url.searchParams, {
    defaultLimit: DEFAULT_BATCHES_PER_PAGE,
    maxLimit: MAX_BATCHES_PER_PAGE,
  })
  if (paging.error) return fail(paging.error, 400, env, request)

  const query = new URLSearchParams()
  query.set('username', `eq.${username}`)
  query.set('selection_date', `gte.${from}`)
  query.append('selection_date', `lte.${to}`)
  query.set('select', 'code,kol_id,username,selection_date,created_at,updated_at,items_total')
  query.set('order', 'selection_date.desc,created_at.desc,code.desc')
  query.set('limit', String(paging.limit + 1))
  query.set('offset', String(paging.offset))
  const { data, headers } = await rest(env, `selection_batches?${query.toString()}`, {
    headers: { Prefer: 'count=exact' },
  })
  const rows = Array.isArray(data) ? data : []
  const hasMore = rows.length > paging.limit
  const pageRows = hasMore ? rows.slice(0, paging.limit) : rows
  const contentRange = headers.get('content-range') || ''
  const total = /^\d+-\d+\/(\d+|\*)$/.test(contentRange) && !contentRange.endsWith('/*')
    ? Number(contentRange.split('/')[1])
    : null
  return json(
    {
      ok: true,
      username,
      from,
      to,
      batches: pageRows.map(batchListRow),
      limit: paging.limit,
      offset: paging.offset,
      total,
      hasMore,
      nextCursor: hasMore ? encodeCursor(paging.offset + paging.limit) : '',
    },
    200,
    env,
    request,
  )
}

export async function onRequest(context) {
  const { request, env = {} } = context
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(env, request) })
  }

  const url = new URL(request.url)
  const rawPath = context.params?.path
  const originalPath = (Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath || ''))
    .replace(/^\/+|\/+$/g, '')
  const path = originalPath.replace(/^api\/selections\/?/, '')
  const allowed = path === 'by-code' || path === 'batch' || path === 'by-kol'
  if (!allowed) return fail('not_found', 404, env, request)
  if ((path === 'by-code' || path === 'by-kol') && request.method !== 'GET') {
    return fail('method_not_allowed', 405, env, request)
  }
  if (path === 'batch' && request.method !== 'POST') {
    return fail('method_not_allowed', 405, env, request)
  }

  const tokens = configuredTokens(env)
  if (!tokens.length) return fail('api_token_not_configured', 503, env, request)
  const provided = requestToken(request)
  if (!provided || !tokens.some((token) => safeEqual(token, provided))) {
    return fail('unauthorized', 401, env, request)
  }

  const limit = checkRateLimit(request, env)
  if (!limit.ok) {
    return json(
      { ok: false, error: 'rate_limited' },
      429,
      env,
      request,
      { 'Retry-After': String(Math.max(1, limit.retryAfter)) },
    )
  }

  try {
    if (path === 'by-code') return await handleByCode(request, env, url)
    if (path === 'batch') return await handleBatch(request, env)
    return await handleByKol(request, env, url)
  } catch (error) {
    if (error?.code === 'supabase_not_configured') return fail('api_not_configured', 503, env, request)
    return fail('upstream_error', 502, env, request)
  }
}
