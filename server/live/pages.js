// The page itself. A snack link carries that snack's photo and live price, so WhatsApp shows a proper card.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { policies } from '../../src/data/site.js'
import { siteUrl } from './core.js'
import { all, one } from './db.js'

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** What Google reads for product results: the photo, the live price and the stock. A snack without a price has none. */
function productData(p, sizes, photos, url) {
  const offers = sizes.filter((s) => s.price).map((s) => ({
    '@type': 'Offer', name: `${p.name} ${s.weight_label}`, sku: s.sku, url, price: s.price, priceCurrency: 'INR',
    availability: `https://schema.org/${s.in_stock ? 'InStock' : 'OutOfStock'}`, itemCondition: 'https://schema.org/NewCondition',
  }))
  if (!offers.length) return ''
  const data = { '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.line || p.name, sku: p.sku, url, image: photos.map((f) => siteUrl() + f), brand: { '@type': 'Brand', name: 'Mama Coco' }, offers }
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`
}

async function snackCard(id, dist) {
  const asked = await one('SELECT * FROM products WHERE sku = ? AND is_active = 1', [id])
  if (!asked) return null
  const parentId = asked.parent_id || asked.sku
  const p = parentId === id ? asked : await one('SELECT * FROM products WHERE sku = ?', [parentId]) || asked
  const sizes = await all('SELECT sku, weight_label, price, in_stock FROM products WHERE (sku = ? OR parent_id = ?) AND is_active = 1 ORDER BY sort_order ASC', [parentId, parentId])
  const prices = sizes.map((s) => s.price).filter((n) => n !== null)
  const price = prices.length ? ` — ${prices.length > 1 ? 'from ' : ''}₹${Math.min(...prices).toLocaleString('en-IN')}` : ''
  const about = [p.line, p.made && `Made with: ${p.made}.`, p.veg ? '100% Vegetarian.' : p.egg && 'Contains eggs.', 'Homemade in Perumbavoor, Kerala. Order online (Razorpay / COD).'].filter(Boolean).join(' ')
  const photo = `/img/share/${parentId}.jpg`
  const url = `${siteUrl()}/snack/${encodeURIComponent(parentId)}`
  const photos = [`/img/packs/${parentId}.webp`, photo].filter((f) => existsSync(path.join(dist, f)))
  return {
    data: productData(p, sizes, photos.length ? photos : ['/img/brand/share.jpg'], url),
    title: `${p.name}${price} (${sizes.map((s) => s.weight_label).join(' / ')}) · Mama Coco`,
    about: about.length > 280 ? `${about.slice(0, 277)}…` : about,
    image: siteUrl() + (existsSync(path.join(dist, photo)) ? photo : '/img/brand/share.jpg'),
    url,
  }
}

// Every page that search engines may list, with its own title and description. The home page keeps the ones in index.html.
const LISTED = new Map([
  ['/', null],
  ['/shop', ['Shop all homemade cookies, bars and mixes · Mama Coco', 'Browse homemade cookies, biscuits, choco treats, bars, mixes and ghee from Mama Coco in Chelamattom, Ernakulam. Delivered across India.']],
  ...policies.map((p) => [p.to, [`${p.label} · Mama Coco`, `${p.label} for orders from Mama Coco, homemade snacks from Chelamattom, Ernakulam, Kerala.`]]),
])
const PRIVATE = /^\/(account|admin|order\/[^/]+)$/

export async function sitemap() {
  const snacks = await all('SELECT sku FROM products WHERE is_active = 1 AND (parent_id IS NULL OR parent_id = \'\' OR parent_id = sku) ORDER BY sort_order ASC, sku ASC')
  const urls = [...LISTED.keys(), ...snacks.map((s) => `/snack/${encodeURIComponent(s.sku)}`)]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${escape(siteUrl() + url)}</loc></url>`).join('\n')}\n</urlset>\n`
}
export const robots = () => `User-agent: *\nAllow: /\nDisallow: /api/\nAllow: /api/products\nSitemap: ${siteUrl()}/sitemap.xml\n`

/** A page without a snack: its own title and address, or a mark that keeps it out of search results. */
function plainPage(html, pathname, missing) {
  const page = pathname.replace(/\/+$/, '') || '/'
  const listed = !missing && LISTED.has(page)
  let out = html.replace(/((?:property="og:image"|name="twitter:image")\s+content=")(\/[^"]+")/gi, (_, a, b) => a + escape(siteUrl()) + b)
  const [title, about] = (listed && LISTED.get(page)) || []
  if (title) {
    out = out.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escape(title)}</title>`)
      .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*/gi, (_, a) => a + escape(about))
      .replace(/(<meta property="og:title" content=")[^"]*/i, (_, a) => a + escape(title))
  }
  const url = escape(siteUrl() + page)
  const tag = listed ? `<link rel="canonical" href="${url}" />\n    <meta property="og:url" content="${url}" />` : '<meta name="robots" content="noindex" />'
  return { html: out.replace('</title>', () => `</title>\n    ${tag}`), status: listed || (!missing && PRIVATE.test(page)) ? 200 : 404 }
}

export function pageRenderer(dist) {
  let html = null
  return async (pathname) => {
    html ??= readFileSync(path.join(dist, 'index.html'), 'utf8')
    const id = pathname.match(/^\/snack\/([a-z0-9_-]+)(?:\/reviews)?\/?$/i)?.[1]?.toLowerCase()
    let failed = false
    const card = id ? await snackCard(id, dist).catch(() => { failed = true }) : null
    // The database is away for a moment: the page still opens, and search engines are not told that it is gone.
    if (failed) return { html, status: 200 }
    if (!card) return plainPage(html, pathname, Boolean(id))
    const [title, about, image, url] = [card.title, card.about, card.image, card.url].map(escape)
    const tags = `<title>${title}</title>
    <meta name="description" content="${about}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:type" content="product" />
    <meta property="og:site_name" content="Mama Coco" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${about}" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${about}" />
    <meta name="twitter:image" content="${image}" />
    ${card.data}`
    const page = html
      .replace(/<title>[\s\S]*?<\/title>/i, '')
      .replace(/<meta\s+(?:name="(?:description|twitter:[^"]+)"|property="og:[^"]+")[^>]*>\s*/gi, '')
      .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
      .replace('<head>', () => `<head>\n    ${tags}`)
    return { html: page, status: 200 }
  }
}
