/**
 * Selection batch submission (public storefront → Supabase).
 *
 * When a creator generates a code, the storefront also stores a read-only
 * snapshot in `selection_batches`. The CRM API reads those rows; this module
 * never reads them back or exposes a token.
 *
 * Best effort: a failed snapshot must not stop the creator from getting a code.
 */

import { supabase, isConfigured } from '../lib/supabase.js'
import { amazonUrlFor } from '../store/linkStore.js'
import { brandName } from '../store/brandStore.js'
import { variantImageFor } from './variantImage.js'
import { getInfluencerRef } from './storage.js'

export function normaliseUsername(value) {
  return String(value ?? '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
}

/** Internal KOL id is optional: the existing creator links only carry `ref`. */
export function getInfluencerKolId() {
  try {
    const search = new URLSearchParams(window.location.search)
    const hashQuery = new URLSearchParams(window.location.hash.split('?')[1] || '')
    for (const key of ['kolId', 'kol_id', 'influencerId', 'influencer_id']) {
      const value = search.get(key) || hashQuery.get(key)
      if (value && value.trim()) return value.trim()
    }
  } catch {
    /* server-side import / no window */
  }
  return ''
}

/** The CRM's selectionDate uses the China business day (Asia/Shanghai). */
export function selectionDateFor(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function displayableImage(url) {
  const value = String(url || '').trim()
  if (!value || /placeholder/i.test(value) || value.startsWith('./')) return ''
  return /^(https?:\/\/|data:image\/)/i.test(value) ? value : ''
}

/**
 * Build the API item shape from the creator's current cart.
 * The site has one main photo plus (at most) one photo per colour; there is no
 * multi-photo gallery, so `images` normally has 1–2 entries.
 */
export function selectionItemsFromCart(cartItems, { lookupBrand = brandName } = {}) {
  const items = []
  for (const line of Array.isArray(cartItems) ? cartItems : []) {
    const product = line?.product
    if (!product) continue
    const specs = { ...(line.specs || {}) }
    const variantImage = displayableImage(variantImageFor(product, specs))
    const mainImage = displayableImage(product.image)
    const images = []
    for (const url of [variantImage, mainImage]) {
      if (url && !images.includes(url)) images.push(url)
    }
    items.push({
      productId: String(product.id || ''),
      sku: String(product.sku || '').trim(),
      name: String(product.name || '').trim(),
      brand: String(lookupBrand(product.brandId) || '').trim(),
      quantity: Math.max(1, Number(line.qty) || 1),
      images,
      thumbnail: images[0] || '',
      productUrl: amazonUrlFor(product.id) || '',
      specs,
    })
  }
  return items
}

export async function recordSelectionBatch({
  code,
  username,
  kolId = '',
  brandId = '',
  createdAt,
  items,
}) {
  if (!isConfigured || !code || !Array.isArray(items) || !items.length) return false
  const iso = createdAt ? new Date(createdAt).toISOString() : new Date().toISOString()
  const date = selectionDateFor(iso)
  if (!date) return false
  try {
    const { error } = await supabase.from('selection_batches').insert(
      {
        code: String(code).trim(),
        username: normaliseUsername(username),
        kol_id: String(kolId || '').trim() || null,
        brand_id: String(brandId || '').trim() || null,
        selection_date: date,
        created_at: iso,
        updated_at: iso,
        items_total: items.length,
        items,
      },
      { ignoreDuplicates: true },
    )
    if (error) {
      /* Table not migrated / offline: the code itself still works. */
      console.warn('[selections] snapshot not saved:', error.message)
      return false
    }
    return true
  } catch (error) {
    console.warn('[selections] snapshot not saved:', error?.message || error)
    return false
  }
}

/** Convenience wrapper used by the two code-generation entry points. */
export function submitCurrentSelection({ code, createdAt, items, brandId = '' }) {
  return recordSelectionBatch({
    code,
    createdAt,
    items,
    brandId,
    username: normaliseUsername(getInfluencerRef()),
    kolId: getInfluencerKolId(),
  })
}
