// Shared cart weight, volumetric weight, and same-shipping-slab upsell math for Mama Coco.

export const FALLBACK_SHIPPING = Object.freeze({
  weightGrams: 180,
  length: 14,
  breadth: 10,
  height: 6,
})

export const DEFAULT_PACKAGING_TARE_GRAMS = 60

export function defaultShippingForSnack(category, weightLabel = '150g') {
  const m = String(weightLabel || '').match(/(\d+(?:\.\d+)?)\s*(kg|g)/i)
  const netGrams = m ? (m[2].toLowerCase() === 'kg' ? Number(m[1]) * 1000 : Number(m[1])) : 150

  if (category === 'mixes') {
    if (netGrams >= 700) return { weightGrams: Math.round(netGrams + 140), length: 12, breadth: 12, height: 18 }
    if (netGrams >= 400) return { weightGrams: Math.round(netGrams + 100), length: 11, breadth: 11, height: 15 }
    return { weightGrams: Math.round(netGrams + 75), length: 10, breadth: 10, height: 12 }
  }
  if (category === 'bars') {
    return { weightGrams: Math.round(netGrams + 15), length: 14, breadth: 5, height: 2.5 }
  }
  if (category === 'choco' && netGrams <= 70) {
    return { weightGrams: Math.round(netGrams + 15), length: 10, breadth: 6, height: 2.5 }
  }
  // Cookies, biscuits, and larger choco jars/packs
  return { weightGrams: Math.round(netGrams + 35), length: 14, breadth: 11, height: 6 }
}

export function normalizeShipping(shipping) {
  const s = shipping && typeof shipping === 'object' ? shipping : {}
  return {
    weightGrams: Number(s.weightGrams) > 0 ? Number(s.weightGrams) : FALLBACK_SHIPPING.weightGrams,
    length: Number(s.length) > 0 ? Number(s.length) : FALLBACK_SHIPPING.length,
    breadth: Number(s.breadth) > 0 ? Number(s.breadth) : FALLBACK_SHIPPING.breadth,
    height: Number(s.height) > 0 ? Number(s.height) : FALLBACK_SHIPPING.height,
  }
}

export function calculateParcelMetrics(items, { tareGrams = DEFAULT_PACKAGING_TARE_GRAMS } = {}) {
  let itemGrams = 0
  let totalVolumeCm3 = 0
  let maxLength = 0
  let maxBreadth = 0
  let stackedHeight = 0

  for (const item of items) {
    const qty = Math.max(0, Math.floor(Number(item.qty) || 0))
    if (qty === 0) continue
    const s = normalizeShipping(item.shipping)
    itemGrams += s.weightGrams * qty
    totalVolumeCm3 += s.length * s.breadth * s.height * qty
    maxLength = Math.max(maxLength, s.length)
    maxBreadth = Math.max(maxBreadth, s.breadth)
    stackedHeight += s.height * qty
  }

  if (itemGrams === 0) {
    return {
      actualWeightKg: 0,
      volumetricWeightKg: 0,
      appliedWeightKg: 0.5,
      dimensions: { length: 14, breadth: 10, height: 6 },
    }
  }

  const safeTare = Math.max(0, Number(tareGrams) || 0)
  const actualWeightKg = Number(((itemGrams + safeTare) / 1000).toFixed(3))
  const volumetricWeightKg = Number((totalVolumeCm3 / 5000).toFixed(3))
  const rawBillable = Math.max(actualWeightKg, volumetricWeightKg)
  const appliedWeightKg = Math.max(0.5, Math.ceil(rawBillable * 2) / 2)

  const length = Number(Math.max(maxLength, 12).toFixed(1))
  const breadth = Number(Math.max(maxBreadth, 10).toFixed(1))
  const heightFromVol = totalVolumeCm3 / (length * breadth)
  const height = Number(Math.max(4, Math.min(stackedHeight, Math.max(heightFromVol, 4))).toFixed(1))

  return {
    actualWeightKg,
    volumetricWeightKg,
    appliedWeightKg,
    dimensions: { length, breadth, height },
  }
}

export const isValidPincode = (pin) => /^[1-9]\d{5}$/.test(String(pin || '').trim())

/**
 * Finds in-stock, priced Mama Coco snacks that mathematically fit inside the remaining
 * capacity of the current 0.5 kg Shiprocket billing slab (checking both actual & volumetric weight).
 */
export function getSlabUpsellInfo(lines, allSkus, { tareGrams = DEFAULT_PACKAGING_TARE_GRAMS, limit = 4 } = {}) {
  const baseItems = lines.map((l) => ({ qty: l.qty, shipping: l.product?.shipping }))
  const current = calculateParcelMetrics(baseItems, { tareGrams })
  const slabGrams = Math.round(current.appliedWeightKg * 1000)
  const usedGrams = Math.round(current.actualWeightKg * 1000)
  const remainingGrams = Math.max(0, slabGrams - usedGrams)
  const fillPercent = slabGrams > 0 ? Math.min(100, Math.round((usedGrams / slabGrams) * 100)) : 100

  const inBagIds = new Set(lines.map((l) => l.product?.id).filter(Boolean))
  const catPriority = { bars: 0, choco: 1, biscuits: 2, cookies: 3, mixes: 4 }
  const seenParents = new Set()
  const candidates = []

  for (const sku of allSkus || []) {
    if (!sku || sku.isActive === false || sku.inStock === false || !sku.price) continue
    const s = normalizeShipping(sku.shipping)
    if (s.weightGrams > remainingGrams) continue
    const next = calculateParcelMetrics([...baseItems, { qty: 1, shipping: s }], { tareGrams })
    if (next.appliedWeightKg !== current.appliedWeightKg) continue

    const parentKey = sku.of || sku.id
    if (seenParents.has(parentKey)) continue
    seenParents.add(parentKey)

    candidates.push({
      product: sku,
      weightGrams: s.weightGrams,
      alreadyInBag: inBagIds.has(sku.id),
      rank: catPriority[sku.category] ?? 5,
    })
  }

  candidates.sort((a, b) => {
    if (a.alreadyInBag !== b.alreadyInBag) return a.alreadyInBag ? 1 : -1
    if (a.rank !== b.rank) return a.rank - b.rank
    return a.product.price - b.product.price
  })

  return {
    slabGrams,
    usedGrams,
    remainingGrams,
    fillPercent,
    appliedWeightKg: current.appliedWeightKg,
    suggestions: candidates.slice(0, limit),
  }
}
