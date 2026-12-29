import { site } from '../data/site'

export const rupees = (n) => (n == null || Number.isNaN(Number(n)) ? '—' : `₹${Number(n).toLocaleString('en-IN')}`)

export const whatsappUrl = (text) => `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(text)}`

export const askPriceUrl = (p) => whatsappUrl(`Hello Mama Coco, please share the price of ${p.name} (${p.weight}).`)
export const askAboutUrl = (p) => whatsappUrl(`Hello Mama Coco, I have a question about ${p.name} (${p.weight}).`)

/** Same order message the previous storefront sent, plus the optional gift tag. */
export function orderMessage({ lines, total, customer, gift }) {
  const text = [
    'Mama Coco Order',
    '',
    ...lines.map(({ product, qty }) => `• ${product.name} (${product.weight}) × ${qty} — ${rupees(product.price * qty)}`),
    '',
    `Total: ${rupees(total)}`,
  ]
  if (gift) {
    text.push('', 'This is a gift hamper.')
    if (gift.to) text.push(`For: ${gift.to}`)
    if (gift.message) text.push(`Note: ${gift.message}`)
  }
  text.push('', `Customer: ${customer.name}`, `Delivery: ${customer.city}, Kerala ${customer.pincode}`)
  return text.join('\n')
}
