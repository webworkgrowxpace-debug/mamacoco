// The owner's page: orders, products and delivery settings.
import { isEmailConfigured, sendCustomerOrderEmail } from '../mailer.js'
import { buildDeliveredReviewWaUrl, isWhatsAppConfigured, sendCustomerOrderWhatsApp, whatsAppUsage } from '../whatsapp.js'
import { requireAdmin } from './auth.js'
import { Reply, clientIp, decimal, env, fail, setting, siteUrl, text, whole } from './core.js'
import { all, db, loadSkus, one, run, shippingSettings } from './db.js'
import { alertOwner, announcePickup, bookPickup, isPaidFor, orderById, orderLink, toOrder } from './orders.js'

const STATUSES = ['pending', 'confirmed', 'ready_to_pickup', 'shipped', 'delivered', 'cancelled']
const flag = (v) => (v ? 1 : 0)
const priceOf = (v) => (v === '' || v === null || v === undefined ? null : Math.max(0, whole(v)))

// Orders come 100 at a time, filtered here, so a big day never hides orders from the owner.
async function listOrders(query) {
  const where = ['1 = 1']
  const args = []
  const status = text(query.status)
  if (status && status !== 'all') { where.push('status = ?'); args.push(status) }
  const q = text(query.q)
  if (q) {
    where.push('(order_number LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR pin LIKE ?)')
    args.push(...Array(4).fill(`%${q.replace(/[\\%_]/g, '\\$&')}%`))
  }
  if (whole(query.before) > 0) { where.push('id < ?'); args.push(whole(query.before)) }
  const rows = await all(`SELECT * FROM orders WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 101`, args)
  const sum = await one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'confirmed'), 0) AS to_pack,
            COALESCE(SUM(status IN ('ready_to_pickup', 'shipped')), 0) AS pickups,
            COALESCE(SUM(IF(status <> 'cancelled' AND payment_status IN ('paid', 'cod_confirmed'), COALESCE(grand_total, subtotal), 0)), 0) AS revenue
     FROM orders`)
  return {
    orders: rows.slice(0, 100).map(toOrder),
    hasMoreOrders: rows.length > 100,
    orderStats: { total: Number(sum.total), toPack: Number(sum.to_pack), pickups: Number(sum.pickups), revenue: Number(sum.revenue) },
  }
}

async function overview(req, query) {
  const list = await listOrders(query)
  if (query.view === 'orders') return list
  const usage = await whatsAppUsage(env)
  return {
    skus: await loadSkus(true),
    ...list,
    shippingSettings: await shippingSettings(),
    integrations: {
      razorpay: Boolean(setting('RAZORPAY_KEY_ID') && setting('RAZORPAY_KEY_SECRET')),
      shiprocket: Boolean(setting('SHIPROCKET_EMAIL') && setting('SHIPROCKET_PASSWORD')),
      whatsapp: isWhatsAppConfigured(env),
      whatsappSent: usage.sent,
      whatsappLimit: usage.limit,
      ownerWhatsApp: setting('OWNER_WHATSAPP_NUMBER', '917558888422'),
      email: isEmailConfigured(env),
      yourAddress: clientIp(req), // must be the owner's own connection, or the OTP limit per connection is wrong
    },
  }
}

async function reviewLinks(order) {
  const known = new Map((await all('SELECT sku, parent_id, name FROM products')).map((r) => [r.sku, r]))
  const links = new Map()
  for (const it of order.items) {
    if (!known.has(it.sku)) continue // deleted since: its page is gone
    const id = known.get(it.sku).parent_id || it.sku
    if (!links.has(id)) links.set(id, { productId: id, name: it.name, url: `${siteUrl()}/snack/${encodeURIComponent(id)}/reviews` })
  }
  return [...links.values()]
}

async function findOrder(body) {
  return await orderById(whole(body.id)) || fail('Order not found.', 404)
}

const productValues = (weight, s) => [
  weight, priceOf(s.price), Math.max(1, whole(s.weightGrams ?? 180)),
  Math.max(0.5, decimal(s.length, 14)), Math.max(0.5, decimal(s.breadth, 10)), Math.max(0.5, decimal(s.height, 6)), flag(s.inStock), flag(s.isActive),
]
const PRODUCT_COLUMNS = 'weight_label=?, price=?, weight_grams=?, length_cm=?, breadth_cm=?, height_cm=?, in_stock=?, is_active=?'

const actions = {
  async 'save-skus-bulk'(body) {
    const rows = (Array.isArray(body.skus) ? body.skus : []).filter((r) => text(r?.id ?? r?.sku))
    const conn = await (await db()).getConnection()
    try {
      await conn.beginTransaction()
      for (const r of rows) await run(`UPDATE products SET ${PRODUCT_COLUMNS} WHERE sku=?`, [...productValues(text(r.weight) || '150g', r), text(r.id ?? r.sku)], conn)
      await conn.commit()
    } catch (err) {
      await conn.rollback().catch(() => {})
      throw err
    } finally {
      conn.release()
    }
    return { ok: true, updated: rows.length }
  },

  async 'save-sku'(body) {
    const s = body.sku || {}
    const id = text(s.id)
    if (!id) fail('SKU id required.')
    await run(`UPDATE products SET ${PRODUCT_COLUMNS}, name=?, category=?, made=?, line=?, note=?, veg=?, egg=? WHERE sku=?`, [
      ...productValues(text(s.weight) || '150g', { ...s, ...s.shipping }),
      text(s.name), text(s.category) || 'cookies', text(s.made) || null, text(s.line), text(s.note), flag(s.veg), flag(s.egg), id,
    ])
    return { ok: true }
  },

  async 'toggle-stock'(body) {
    const id = text(body.id ?? body.sku)
    if (!id) fail('SKU id required.')
    if (!await one('SELECT sku FROM products WHERE sku = ?', [id])) fail('Snack not found.', 404)
    await run('UPDATE products SET in_stock = ? WHERE sku = ?', [flag(body.inStock), id])
    return { ok: true, id, inStock: Boolean(body.inStock) }
  },

  /** Deletes one size, or a whole snack with its sizes. Placed orders keep their own copy of names and prices. */
  async 'delete-sku'(body) {
    const id = text(body.id)
    if (!id || !await one('SELECT sku FROM products WHERE sku = ?', [id])) fail('Snack not found.', 404)
    // An empty table is filled again with the starting snacks, so the last one stays.
    if (!await one('SELECT sku FROM products WHERE sku <> ? AND (parent_id IS NULL OR parent_id <> ?) LIMIT 1', [id, id])) fail('This is the last snack in the shop, so it cannot be deleted.', 409)
    const gone = await run('DELETE FROM products WHERE sku = ? OR parent_id = ?', [id, id])
    return { ok: true, deleted: gone.affectedRows }
  },

  async 'update-order-status'(body) {
    const status = text(body.status)
    if (!STATUSES.includes(status)) fail('Invalid status.')
    const before = await findOrder(body)
    if (before.status === status) return { ok: true, unchanged: true }
    if (!isPaidFor(before) && status !== 'cancelled') fail('This order is not paid yet. It moves to Confirmed by itself when the payment arrives.', 409)
    if (before.status === 'cancelled' && status !== 'confirmed') fail('This order is cancelled. Set it back to Confirmed first.', 409)
    // COD money is collected at the door, so delivered means paid.
    let payment = before.paymentStatus
    if (before.paymentMode === 'cod' && payment !== 'refunded') payment = status === 'delivered' ? 'paid' : 'cod_confirmed'
    const changed = await run('UPDATE orders SET status = ?, payment_status = ? WHERE id = ? AND status = ?', [status, payment, before.id, before.status])
    if (changed.affectedRows !== 1) fail('This order was just changed somewhere else. Refresh and try again.', 409)
    const order = await orderById(before.id)

    const todo = []
    if (status === 'cancelled') {
      if (order.paymentMode === 'prepaid' && order.paymentStatus === 'paid') todo.push('refund the customer in Razorpay')
      if (order.awbCode) todo.push('cancel the pickup in Shiprocket')
    }
    const reply = { ok: true, paymentStatus: payment, warning: todo.length ? `Order cancelled. You still need to ${todo.join(' and ')}.` : null, reviewWhatsapp: null, reviewWaUrl: null }
    if (!['shipped', 'delivered'].includes(status)) return reply

    const link = orderLink(order.orderNumber)
    const reviews = status === 'delivered' ? await reviewLinks(order) : []
    if (status === 'delivered') reply.reviewWaUrl = buildDeliveredReviewWaUrl(order, link, reviews)
    reply.reviewWhatsapp = await sendCustomerOrderWhatsApp(env, order, link, status, reviews).catch(() => null)
    throw new Reply(reply, 200, () => sendCustomerOrderEmail(env, order, link, status, reviews))
  },

  async 'send-review-whatsapp'(body) {
    const order = await findOrder(body)
    if (order.status !== 'delivered') fail('Send the review link after the order is delivered.', 409)
    const link = orderLink(order.orderNumber)
    const reviews = await reviewLinks(order)
    const sent = await sendCustomerOrderWhatsApp(env, order, link, 'delivered', reviews)
    return { ok: true, sent: Boolean(sent.ok), unconfigured: Boolean(sent.unconfigured), skipped: Boolean(sent.skipped), error: sent.error ?? null, reviewWaUrl: buildDeliveredReviewWaUrl(order, link, reviews), reviewLinks: reviews }
  },

  async 'ready-to-pickup'(body) {
    const order = await findOrder(body)
    if (!isPaidFor(order)) fail('This order is not paid yet, so it cannot be shipped.', 409)
    if (!['confirmed', 'ready_to_pickup'].includes(order.status)) fail(`This order is ${order.status.replaceAll('_', ' ')}, so a pickup cannot be booked.`, 409)
    let booked
    try {
      booked = await bookPickup(order.id)
    } catch (err) {
      if (err.message === 'SHIPROCKET_NOT_CONFIGURED') fail('Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD on the server to notify Shiprocket.', 503, { unconfigured: true })
      fail(err.message, 502)
    }
    if (booked.alreadyScheduled) return booked
    throw new Reply(booked, 200, () => announcePickup(order.id, booked))
  },

  async 'resend-whatsapp'(body) {
    const sent = await alertOwner(await findOrder(body))
    if (!sent.ok) fail(sent.error || 'Could not send WhatsApp alert.', sent.unconfigured ? 503 : 502)
    return { ok: true, messageId: sent.messageId }
  },

  async 'save-shipping-settings'(body) {
    const s = body.settings || {}
    const pin = text(s.pickupPincode ?? '683550')
    if (!/^[1-9]\d{5}$/.test(pin)) fail('Pickup PIN must be 6 digits.')
    await run(
      `INSERT INTO shipping_settings (id, pickup_pincode, packaging_tare_grams, free_shipping_threshold, courier_mode, cod_enabled) VALUES (1, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE pickup_pincode=VALUES(pickup_pincode), packaging_tare_grams=VALUES(packaging_tare_grams), free_shipping_threshold=VALUES(free_shipping_threshold), courier_mode=VALUES(courier_mode), cod_enabled=VALUES(cod_enabled)`,
      [pin, Math.max(0, whole(s.packagingTareGrams ?? 60)), Math.max(0, whole(s.freeShippingThreshold)), s.courierMode === 'recommended' ? 'recommended' : 'cheapest', flag(s.codEnabled)])
    return { ok: true }
  },
}

export async function admin({ req, query, body }) {
  await requireAdmin(req)
  if (req.method === 'GET') return overview(req, query)
  if (req.method !== 'POST') fail('Method not allowed', 405)
  const action = text(body.action)
  return Object.hasOwn(actions, action) ? actions[action](body) : fail('Unknown admin action.')
}
