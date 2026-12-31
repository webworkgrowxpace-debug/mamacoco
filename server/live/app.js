// The live site: the built pages and the API in one Express app.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import compression from 'compression'
import express from 'express'
import { admin } from './admin.js'
import { auth } from './auth.js'
import { checkout } from './checkout.js'
import { Reply } from './core.js'
import { loadSkus, one, shippingSettings } from './db.js'
import { orders, shippingRate } from './orders.js'
import { pageRenderer, robots, sitemap } from './pages.js'
import { reviews } from './reviews.js'
import { razorpayWebhook, whatsappWebhook } from './webhooks.js'

const dist = fileURLToPath(new URL('../../dist', import.meta.url))

async function products() {
  const [skus, { pickupPincode, packagingTareGrams, freeShippingThreshold, codEnabled }] = await Promise.all([loadSkus(), shippingSettings()])
  return { skus, shippingSettings: { pickupPincode, packagingTareGrams, freeShippingThreshold, codEnabled } }
}
const health = async () => ({ ok: Boolean(await one('SELECT 1 AS ok')) })

// What a customer reads if something unexpected breaks. The reason goes to the runtime log only.
const routes = {
  products: [products, 'Failed to load products.'],
  health: [health, 'The database is not connected.'],
  auth: [auth, 'Something went wrong. Please try again.'],
  orders: [orders, 'Could not load orders.'],
  'shipping-rate': [shippingRate, 'Unexpected shipping calculation error.'],
  checkout: [checkout, 'Something went wrong while placing your order. Please try again.'],
  admin: [admin, 'That did not work. Please refresh and try again.'],
  reviews: [reviews, 'Reviews are not available right now. Please try again.'],
  'razorpay-webhook': [razorpayWebhook, 'Please send this again.'],
  'whatsapp-webhook': [whatsappWebhook, 'Please send this again.'],
}

function parse(raw) {
  try {
    const data = JSON.parse(raw)
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch { return {} }
}

async function api(req, res) {
  const name = req.params.name.replace(/\.php$/, '')
  if (!Object.hasOwn(routes, name)) return res.status(404).json({ error: 'Not found.' })
  const [handler, sorry] = routes[name]
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
  let reply
  try {
    reply = new Reply(await handler({ req, res, query: req.query, raw, body: parse(raw) }))
  } catch (err) {
    if (err instanceof Reply) reply = err
    else {
      console.error(`Mama Coco ${name}:`, err.message)
      reply = new Reply({ error: sorry }, 500)
    }
  }
  res.status(reply.status).set('Cache-Control', 'no-store')
  if (typeof reply.body === 'string') res.type('text/plain').send(reply.body)
  else res.json(reply.body)
  if (reply.after) {
    try { await reply.after() } catch (err) { console.error(`Mama Coco ${name}, after the answer:`, err.message) }
  }
}

export function createApp() {
  const app = express()
  const page = pageRenderer(dist)
  app.disable('x-powered-by')
  app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' }); next() })
  app.use(compression())
  app.all('/api/:name', express.raw({ type: () => true, limit: '500kb' }), api)
  app.get('/robots.txt', (req, res) => { res.type('text/plain').send(robots()) })
  app.get('/sitemap.xml', async (req, res) => { res.type('application/xml').send(await sitemap()) })
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', index: false, redirect: false }))
  app.use(express.static(dist, { maxAge: '1h', index: false, redirect: false, setHeaders: (res, file) => { if (file.endsWith('.html')) res.set('Cache-Control', 'no-cache') } }))
  app.use(async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' })
    if (req.path.startsWith('/api/') || /\.[a-z0-9]{2,5}$/i.test(req.path)) return res.status(404).type('text/plain').send('Not found')
    const { html, status } = await page(req.path)
    return res.status(status).set('Cache-Control', 'no-cache').type('html').send(html)
  })
  // Express knows an error handler by its four arguments.
  app.use((err, req, res, next) => {
    if (!err.status || err.status >= 500) console.error('Mama Coco page:', err.message)
    if (res.headersSent) return next(err)
    return res.status(err.status || 500).json({ error: 'Something went wrong. Please try again.' })
  })
  return app
}
