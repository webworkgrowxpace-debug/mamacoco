import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { byId, products, sizesOf } from './src/data/products.js'
import { site } from './src/data/site.js'
import { createLocalApiMiddleware } from './server/local-api.js'

const escapeHtml = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function snackMetaForPath(cleanPath, baseUrl = '') {
  const m = cleanPath.match(/^\/snack\/([\w-]+)(?:\/reviews)?$/)
  if (!m) return null
  const hit = byId[m[1]]
  if (!hit) return null
  const parent = hit.of ? byId[hit.of] : hit
  if (!parent) return null
  const allSizes = sizesOf(parent)
  const sizeLabel = allSizes.map((s) => s.weight).join(' / ')
  const prices = allSizes.map((s) => s.price).filter((p) => p != null)
  const priceStr = prices.length ? `${prices.length > 1 ? 'from ' : ''}₹${Math.min(...prices)}` : ''
  const title = `${parent.name}${priceStr ? ` — ${priceStr}` : ''} (${sizeLabel}) · Mama Coco`
  const diet = parent.veg ? '100% Vegetarian.' : parent.egg ? 'Contains eggs.' : ''
  const desc = [
    parent.line,
    parent.made ? `Made with: ${parent.made}.` : '',
    diet,
    'Homemade in Perumbavoor, Kerala. Order online (Razorpay / COD).',
  ].filter(Boolean).join(' ').slice(0, 280)
  const image = `${baseUrl}/img/share/${parent.id}.jpg`
  const url = baseUrl ? `${baseUrl}/snack/${parent.id}` : ''
  return { title, desc, image, url }
}

function injectSnackOg(html, cleanPath, baseUrl = '') {
  const meta = snackMetaForPath(cleanPath, baseUrl)
  if (!meta) return html
  const og = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.desc)}" />`,
    meta.url && `<link rel="canonical" href="${escapeHtml(meta.url)}" />`,
    meta.url && `<meta property="og:url" content="${escapeHtml(meta.url)}" />`,
    '<meta property="og:type" content="product" />',
    '<meta property="og:site_name" content="Mama Coco" />',
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.desc)}" />`,
    `<meta property="og:image" content="${escapeHtml(meta.image)}" />`,
    '<meta property="og:image:type" content="image/jpeg" />',
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.desc)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(meta.image)}" />`,
  ].filter(Boolean).join('\n    ')
  return html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+(?:name="(?:description|twitter:[^"]+)"|property="og:[^"]+")[^>]*>\s*/gi, '')
    .replace('<head>', `<head>\n    ${og}\n`)
}

// Structured data + pre-rendered per-snack OG pages so WhatsApp/social previews always show the snack card.
function structuredData() {
  const graph = [
    {
      '@type': 'Organization',
      name: 'Mama Coco',
      slogan: 'Homemade With Love',
      address: site.address.join(', '),
      contactPoint: { '@type': 'ContactPoint', contactType: 'sales', telephone: `+${site.whatsapp}` },
    },
    ...products.filter((p) => p.price).map((p) => ({
      '@type': 'Product',
      name: p.name,
      description: p.line,
      size: p.weight,
      brand: { '@type': 'Brand', name: 'Mama Coco' },
      offers: { '@type': 'Offer', price: p.price, priceCurrency: 'INR' },
    })),
  ]
  return {
    name: 'structured-data',
    transformIndexHtml(html, { server, originalUrl = '/' }) {
      const cleanPath = originalUrl.split('?')[0].replace(/\/+$/, '') || '/'
      const devBase = server ? `http://localhost:${server.config.server.port || 5188}` : ''
      const patched = server ? injectSnackOg(html, cleanPath, devBase) : html
      return {
        html: patched,
        tags: [{
          tag: 'script', attrs: { type: 'application/ld+json' }, injectTo: 'head',
          children: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }),
        }],
      }
    },
    closeBundle() {
      if (!existsSync('dist/index.html')) return
      const html = readFileSync('dist/index.html', 'utf8')
      for (const p of products) {
        mkdirSync(`dist/snack/${p.id}`, { recursive: true })
        writeFileSync(`dist/snack/${p.id}/index.html`, injectSnackOg(html, `/snack/${p.id}`, ''))
      }
    },
  }
}

function readRawDotEnv(path = '.env') {
  if (!existsSync(path)) return {}
  const out = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue
    const idx = trimmed.indexOf('=')
    const key = trimmed.slice(0, idx).trim()
    let val = trimmed.slice(idx + 1).trim()
    if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }
  return out
}

function localApiServer(env) {
  return {
    name: 'mamacoco-local-api',
    configureServer(server) {
      server.middlewares.use(createLocalApiMiddleware(env))
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...readRawDotEnv('.env') }
  return {
    plugins: [react(), structuredData(), localApiServer(env)],
    server: { port: 5188, strictPort: true },
    build: { assetsInlineLimit: 2048 },
  }
})
