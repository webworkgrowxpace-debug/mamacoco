import { categoryLabel } from '../data/products'
import { rupees } from './order'

export function snackShareUrl(baseProduct) {
  return `${window.location.origin}/snack/${encodeURIComponent(baseProduct.id)}`
}

export function buildSnackShareText(product, size, allSizes = []) {
  const url = snackShareUrl(product)
  const lines = [`🍪 *${product.name}* (${size?.weight || product.weight})`]

  const activePrice = size?.price != null ? rupees(size.price) : 'Price on WhatsApp'
  lines.push(`💰 *${activePrice}* · ${categoryLabel(product.category)}`)

  if (allSizes.length > 1) {
    const others = allSizes
      .filter((s) => s.id !== size?.id)
      .map((s) => `${s.weight}${s.price != null ? ` (${rupees(s.price)})` : ''}`)
      .join(', ')
    if (others) lines.push(`📦 Also available: ${others}`)
  }

  if (product.line) lines.push(`✨ ${product.line}`)

  if (product.made) {
    lines.push('')
    lines.push(`🥣 *Ingredients:* ${product.made}.`)
  }

  if (product.veg) lines.push('🌱 100% Vegetarian')
  else if (product.egg) lines.push('🥚 Contains eggs')

  lines.push('')
  lines.push('🛍️ *Order online (Razorpay / COD):*')
  lines.push(url)
  lines.push('📍 Mama Coco — Homemade With Love · Perumbavoor, Kerala')

  return lines.join('\n')
}

export function buildSnackWhatsAppShareUrl(product, size, allSizes = []) {
  return `https://wa.me/?text=${encodeURIComponent(buildSnackShareText(product, size, allSizes))}`
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
    return true
  }
}

export async function shareSnack(product, baseProduct, size, allSizes = []) {
  const url = snackShareUrl(baseProduct)
  const title = `${product.name} · Mama Coco`
  const text = buildSnackShareText(product, size, allSizes)

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title, text, url })
      return { mode: 'native' }
    } catch (err) {
      if (err?.name === 'AbortError') return { mode: 'cancelled' }
    }
  }

  await copyText(url)
  return { mode: 'copied' }
}
