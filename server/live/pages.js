// The page itself. A snack link carries that snack's photo and live price, so WhatsApp shows a proper card.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { siteUrl } from './core.js'
import { all, one } from './db.js'

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

async function snackCard(id, dist) {
  const asked = await one('SELECT * FROM products WHERE sku = ?', [id])
  if (!asked) return null
  const parentId = asked.parent_id || asked.sku
  const p = parentId === id ? asked : await one('SELECT * FROM products WHERE sku = ?', [parentId]) || asked
  const sizes = await all('SELECT weight_label, price FROM products WHERE sku = ? OR parent_id = ? ORDER BY sort_order ASC', [parentId, parentId])
  const prices = sizes.map((s) => s.price).filter((n) => n !== null)
  const price = prices.length ? ` — ${prices.length > 1 ? 'from ' : ''}₹${Math.min(...prices).toLocaleString('en-IN')}` : ''
  const about = [p.line, p.made && `Made with: ${p.made}.`, p.veg ? '100% Vegetarian.' : p.egg && 'Contains eggs.', 'Homemade in Perumbavoor, Kerala. Order online (Razorpay / COD).'].filter(Boolean).join(' ')
  const photo = `/img/share/${parentId}.jpg`
  return {
    title: `${p.name}${price} (${sizes.map((s) => s.weight_label).join(' / ')}) · Mama Coco`,
    about: about.length > 280 ? `${about.slice(0, 277)}…` : about,
    image: siteUrl() + (existsSync(path.join(dist, photo)) ? photo : '/img/brand/share.jpg'),
    url: `${siteUrl()}/snack/${encodeURIComponent(parentId)}`,
  }
}

export function pageRenderer(dist) {
  let html = null
  return async (pathname) => {
    html ??= readFileSync(path.join(dist, 'index.html'), 'utf8')
    const id = pathname.match(/^\/snack\/([a-z0-9_-]+)(?:\/reviews)?\/?$/i)?.[1]?.toLowerCase()
    const card = id ? await snackCard(id, dist).catch(() => null) : null
    if (!card) return html.replace(/((?:property="og:image"|name="twitter:image")\s+content=")(\/[^"]+")/gi, (_, a, b) => a + escape(siteUrl()) + b)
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
    <meta name="twitter:image" content="${image}" />`
    return html
      .replace(/<title>[\s\S]*?<\/title>/i, '')
      .replace(/<meta\s+(?:name="(?:description|twitter:[^"]+)"|property="og:[^"]+")[^>]*>\s*/gi, '')
      .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
      .replace('<head>', () => `<head>\n    ${tags}`)
  }
}
