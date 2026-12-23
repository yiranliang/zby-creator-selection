/**
 * Stable variant identity for selection codes
 * ─────────────────────────────────────────
 * Selection codes used to store a variant's *position* in the product's
 * colour × size grid. Deleting an earlier colour shifted every later position,
 * so an old code could resolve to a different colour. This module gives each
 * variant a stable token instead.
 *
 * Key → token
 *   A variant key is a canonical, order-independent serialisation of the
 *   spec values: `Colour=Green|Size=S`. A product's `variantIds` map holds
 *   `key → token`; when a colour is renamed the editor moves the existing
 *   token to the new key (see `nextVariantIds`). Deleted variants lose their
 *   mapping, so old codes report "please check the variant" instead of
 *   silently pointing at the next colour.
 *
 * Deterministic fallback
 *   Products saved before the `variant_ids` column existed have no map. Both
 *   encoder and decoder then derive the same token from the key with FNV-1a;
 *   delete/reorder still works, only a rename loses the old token.
 *
 * Pure functions only — imported by the encoder/decoder and the admin editor.
 */

import { isColourType } from './variantImage.js'
import { isSizeType } from './sizes.js'

const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const VARIANT_TOKEN_LENGTH = 6
const TOKEN_SPACE = 62n ** BigInt(VARIANT_TOKEN_LENGTH)

/** `specs` → canonical key, independent of property / display order */
export function variantIdentityKey(specs) {
  const pairs = Object.entries(specs && typeof specs === 'object' ? specs : {})
    .map(([type, value]) => [String(type), String(value ?? '').trim()])
    .filter(([, value]) => value)
    .sort((a, b) => a[0].localeCompare(b[0]))
  if (!pairs.length) return ''
  return pairs.map(([type, value]) => `${encodeURIComponent(type)}=${encodeURIComponent(value)}`).join('|')
}

export function isValidVariantToken(value) {
  return typeof value === 'string' && new RegExp(`^[0-9A-Za-z]{${VARIANT_TOKEN_LENGTH}}$`).test(value)
}

function fixedBase62(value) {
  let n = value % TOKEN_SPACE
  if (n < 0n) n += TOKEN_SPACE
  let out = ''
  for (let i = 0; i < VARIANT_TOKEN_LENGTH; i += 1) {
    out = B62[Number(n % 62n)] + out
    n /= 62n
  }
  return out
}

/** Deterministic 6-char token for a canonical variant key (FNV-1a 64-bit). */
export function stableVariantToken(key) {
  const source = `variant:${String(key ?? '')}`
  let hash = 1469598103934665603n
  for (let i = 0; i < source.length; i += 1) {
    hash ^= BigInt(source.charCodeAt(i))
    hash = (hash * 1099511628211n) & 0xffffffffffffffffn
  }
  return fixedBase62(hash)
}

export function normalizeVariantIds(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out = {}
  for (const [key, token] of Object.entries(value)) {
    if (key && isValidVariantToken(token)) out[String(key)] = token
  }
  return out
}

/** Size spellings that mean the same variant in old codes. */
const SIZE_ALIAS_GROUP = new Set(['2xl', 'xxl'])

/** Every spelling of a specs key that should match the same variant. */
function aliasSpecVariants(specs) {
  let variants = [{ ...(specs || {}) }]
  for (const [type, value] of Object.entries(specs || {})) {
    if (!SIZE_ALIAS_GROUP.has(String(value).toLowerCase())) continue
    const spellings = ['2XL', '2xl', 'XXL', 'xxl']
    variants = variants.flatMap((current) =>
      spellings.map((spelling) => ({ ...current, [type]: spelling })),
    )
  }
  return variants
}

/** Token for one variant of a product: persisted map first, hash fallback. */
export function variantTokenFor(product, specs) {
  const key = variantIdentityKey(specs)
  const stored = normalizeVariantIds(product?.variantIds)[key]
  return stored || stableVariantToken(key)
}

/**
 * Tokens that should resolve this variant when decoding an old code:
 * the canonical token plus tokens for 2XL/XXL spellings (old sheets and codes
 * used both). Used only by the decoder — new codes encode the canonical token.
 */
export function variantTokenCandidates(product, specs) {
  const map = normalizeVariantIds(product?.variantIds)
  const tokens = new Set()
  for (const variant of aliasSpecVariants(specs)) {
    const key = variantIdentityKey(variant)
    tokens.add(map[key] || stableVariantToken(key))
  }
  return [...tokens]
}

function cartesianSpecs(specs) {
  const axes = Object.keys(specs || {})
  if (!axes.length) return [{}]
  let combos = [{}]
  for (const type of axes) {
    const list = (Array.isArray(specs[type]) ? specs[type] : [specs[type]])
      .map((value) => String(value ?? '').trim())
      .filter(Boolean)
    if (!list.length) return []
    combos = combos.flatMap((combo) => list.map((value) => ({ ...combo, [type]: value })))
  }
  return combos
}

/**
 * Build the next `variantIds` map after a product editor save.
 *
 * - Existing variants keep their token.
 * - A colour/size rename (from the editor's rename pairs) carries the old
 *   token onto the new key.
 * - New variants get the deterministic fallback token, so a code issued
 *   before the map was persisted still decodes.
 * - Deleted variants are dropped: old codes for that colour become uncertain.
 */
export function nextVariantIds(previousIds, previousSpecs, nextSpecs, renamePlan = {}) {
  const previous = normalizeVariantIds(previousIds)
  const reverseColour = new Map(
    (renamePlan?.colour || []).map((pair) => [String(pair.to).toLowerCase(), String(pair.from)]),
  )
  const reverseSize = new Map(
    (renamePlan?.size || []).map((pair) => [String(pair.to).toLowerCase(), String(pair.from)]),
  )
  const out = {}
  for (const specs of cartesianSpecs(nextSpecs)) {
    const key = variantIdentityKey(specs)
    let token = previous[key]
    if (!token) {
      const oldSpecs = { ...specs }
      for (const [type, value] of Object.entries(oldSpecs)) {
        const lower = String(value).toLowerCase()
        if (isColourType(type) && reverseColour.has(lower)) oldSpecs[type] = reverseColour.get(lower)
        else if (isSizeType(type) && reverseSize.has(lower)) oldSpecs[type] = reverseSize.get(lower)
      }
      const oldKey = variantIdentityKey(oldSpecs)
      /* Rename preservation must also work for products whose map has not been
       * persisted yet: the old code carried the deterministic fallback token. */
      if (oldKey !== key) token = previous[oldKey] || stableVariantToken(oldKey)
      /* 2XL → XXL canonicalisation: keep a mapped old token if one exists. */
      if (!token) {
        for (const variant of aliasSpecVariants(specs)) {
          const aliasKey = variantIdentityKey(variant)
          if (aliasKey !== key && previous[aliasKey]) {
            token = previous[aliasKey]
            break
          }
        }
      }
    }
    out[key] = token || stableVariantToken(key)
  }
  return out
}
