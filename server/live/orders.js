// Orders: the shared shape, payment and confirmation steps, courier rates and booking.
import crypto from 'node:crypto'
import { calculateParcelMetrics, isValidPincode } from '../../src/lib/shipping.js'
import { dispatchShiprocketPickup, fetchShiprocketRate, trackShiprocketAwb, setTokenStore } from '../shiprocket.js'
import { sendCustomerOrderWhatsApp, sendOwnerOrderAlert, sendOwnerText, setMessageCounter } from '../whatsapp.js'
import { sendCustomerOrderEmail } from '../mailer.js'
import { currentUser } from './auth.js'
import { env, fail, hmac, same, setting, sha256, siteUrl, text, whole } from './core.js'
import { all, databasePassword, one, run, shippingOf, shippingSettings, withLock } from './db.js'

setMessageCounter({
  sent: async (month) => (await one('SELECT sent FROM whatsapp_usage WHERE month = ?', [month]))?.sent || 0,
  // One step in the database, so messages sent together cannot pass the limit.
  reserve: async (month, limit) => {
    await run('INSERT IGNORE INTO whatsapp_usage (month, sent) VALUES (?, 0)', [month])
    return (await run('UPDATE whatsapp_usage SET sent = sent + 1 WHERE month = ? AND sent < ?', [month, limit])).affectedRows === 1
  },
  release: (month) => run('UPDATE whatsapp_usage SET sent = sent - 1 WHERE month = ? AND sent > 0', [month]),
})
setTokenStore({
  load: async () => (await one('SELECT token FROM shiprocket_tokens WHERE id = 1 AND expires_at > NOW()'))?.token || null,
  save: (token, ttlMs) => run('INSERT INTO shiprocket_tokens (id, token, expires_at) VALUES (1, ?, DATE_ADD(NOW(), INTERVAL ? SECOND)) ON DUPLICATE KEY UPDATE token = VALUES(token), expires_at = VALUES(expires_at)', [token, Math.floor(ttlMs / 1000)]),
})

export const receiptToken = (orderNumber) => {
  const secret = setting('RAZORPAY_KEY_SECRET') || databasePassword()
  if (!secret) throw new Error('No secret to sign receipt links with.')
  return hmac(secret, `receipt:${orderNumber}`).slice(0, 24)
}
export const orderLink = (orderNumber) => `${siteUrl()}/order/${encodeURIComponent(orderNumber)}?token=${receiptToken(orderNumber)}`

/** MySQL time (India) to an ISO date every browser reads the same way. */
export const iso = (t) => (t ? `${t.replace(' ', 'T')}+05:30` : null)

/** A database row as the rest of the server uses it. */
export const toOrder = (r) => ({
  id: r.id,
  orderNumber: r.order_number,
  customerName: r.customer_name,
  email: r.email,
  phone: r.phone,
  address: r.address,
  town: r.town,
  state: r.state,
  pin: r.pin,
  giftTag: r.gift_tag,
  note: r.note,
  items: typeof r.items_json === 'string' ? JSON.parse(r.items_json) : r.items_json,
  subtotal: r.subtotal,
  unpricedCount: r.unpriced_count,
  shippingFee: r.shipping_fee,
  courierName: r.courier_name,
  estimatedEtd: r.estimated_etd,
  appliedWeightKg: Number(r.applied_weight_kg),
  paymentMode: r.payment_mode,
  paymentStatus: r.payment_status,
  razorpayOrderId: r.razorpay_order_id,
  razorpayPaymentId: r.razorpay_payment_id,
  awbCode: r.awb_code,
  pickupStatus: r.pickup_status,
  pickupScheduledDate: r.pickup_scheduled_date,
  grandTotal: r.grand_total ?? r.subtotal,
  status: r.status,
  createdAt: iso(r.created_at),
  // Only the owner sees these.
  labelUrl: r.label_url,
  whatsappNotifiedAt: r.whatsapp_notified_at,
  shiprocketOrderId: r.shiprocket_order_id,
  shiprocketShipmentId: r.shiprocket_shipment_id,
  courierCompanyId: r.courier_company_id,
  parcelLengthCm: Number(r.parcel_length_cm),
  parcelBreadthCm: Number(r.parcel_breadth_cm),
  parcelHeightCm: Number(r.parcel_height_cm),
  userId: r.user_id,
})
const OWNER_ONLY = ['labelUrl', 'whatsappNotifiedAt', 'shiprocketOrderId', 'shiprocketShipmentId', 'courierCompanyId', 'parcelLengthCm', 'parcelBreadthCm', 'parcelHeightCm', 'userId']
export function orderForCustomer(order) {
  const out = { ...order, receiptToken: receiptToken(order.orderNumber) }
  for (const key of OWNER_ONLY) delete out[key]
  return out
}

const findOrder = async (where, value, conn) => {
  const row = await one(`SELECT * FROM orders WHERE ${where} = ? LIMIT 1`, [value], conn)
  return row ? toOrder(row) : null
}
export const orderById = (id, conn) => findOrder('id', id, conn)
export const orderByNumber = (number) => findOrder('order_number', number)
export const orderByRazorpayId = (id) => findOrder('razorpay_order_id', id)

export const isPaidFor = (order) => ['paid', 'cod_confirmed'].includes(order.paymentStatus)

export async function newOrderNumber() {
  const letters = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '')
  for (;;) {
    const number = `MC-${day}-${Array.from({ length: 6 }, () => letters[crypto.randomInt(32)]).join('')}`
    if (!await one('SELECT 1 AS taken FROM orders WHERE order_number = ?', [number])) return number
  }
}

/** Marks an order paid once. A cancelled order stays cancelled; the owner is told to refund it. */
export async function markPaid(order, paymentId, signature = null) {
  await run(
    `UPDATE orders SET payment_status = 'paid', status = IF(status = 'pending', 'confirmed', status),
       razorpay_payment_id = ?, razorpay_signature = COALESCE(?, razorpay_signature)
     WHERE id = ? AND payment_status NOT IN ('paid', 'refunded')`, [paymentId, signature, order.id])
  return orderById(order.id)
}

export async function alertOwner(order) {
  const sent = await sendOwnerOrderAlert(env, order)
  if (sent.ok) await run('UPDATE orders SET whatsapp_msg_id = ?, whatsapp_notified_at = NOW() WHERE id = ?', [sent.messageId, order.id])
  return sent
}

// One message failing never stops the next one.
async function quietly(what, work) {
  try {
    const result = await work()
    if (result && !result.ok && !result.unconfigured && !result.skipped) console.error(`Mama Coco ${what}:`, result.error)
  } catch (err) {
    console.error(`Mama Coco ${what}:`, err.message)
  }
}

/** Sends the order confirmation exactly once, however many requests ask for it. */
export async function notifyConfirmed(order) {
  const claim = await run('UPDATE orders SET confirm_sent_at = NOW() WHERE id = ? AND confirm_sent_at IS NULL', [order.id])
  if (claim.affectedRows !== 1) return
  if (order.status === 'cancelled') {
    await quietly('refund notice', () => sendOwnerText(env, `Payment received for CANCELLED order #${order.orderNumber}. Please refund it in Razorpay.`))
    return
  }
  const link = orderLink(order.orderNumber)
  await quietly('owner alert', () => alertOwner(order))
  await quietly('customer WhatsApp', () => sendCustomerOrderWhatsApp(env, order, link, 'confirmed'))
  await quietly('customer email', () => sendCustomerOrderEmail(env, order, link, 'confirmed'))
}

/** Reads the asked-for snacks from the database; the fee shown in the snackBox is the fee charged. */
export function parcel(rows, tareGrams) {
  return calculateParcelMetrics(rows.map((r) => ({ qty: r.qty, shipping: shippingOf(r) })), { tareGrams })
}
export const activeProducts = async (skus) => new Map(
  (await all(`SELECT * FROM products WHERE is_active = 1 AND sku IN (${skus.map(() => '?').join(', ')})`, skus)).map((r) => [r.sku, r]))

const asking = new Map()
/**
 * Courier fee for a parcel. Remembered for 30 minutes so a rush does not send one lookup per buyer;
 * if Shiprocket is down, a fee from the last 3 days is used so orders keep working.
 */
export async function courierRate(settings, pin, metrics, cod) {
  const params = { pickupPostcode: settings.pickupPincode, deliveryPostcode: pin, weight: metrics.appliedWeightKg, cod: Boolean(cod), ...metrics.dimensions, courierMode: settings.courierMode }
  const key = sha256(JSON.stringify(params))
  const hit = await one('SELECT payload, fetched_at FROM shipping_rate_cache WHERE cache_key = ?', [key])
  const now = Math.floor(Date.now() / 1000)
  const age = hit ? now - hit.fetched_at : Infinity
  if (age < 1800) return JSON.parse(hit.payload)

  if (!asking.has(key)) asking.set(key, fetchShiprocketRate(env, params).finally(() => asking.delete(key)))
  let fresh
  try {
    fresh = await asking.get(key)
  } catch (err) {
    if (age < 3 * 86_400 && err.message !== 'SHIPROCKET_NOT_CONFIGURED') return JSON.parse(hit.payload)
    throw err
  }
  if (fresh.serviceable) {
    await run('INSERT INTO shipping_rate_cache (cache_key, payload, fetched_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), fetched_at = VALUES(fetched_at)', [key, JSON.stringify(fresh), now])
    if (crypto.randomInt(200) === 0) await run('DELETE FROM shipping_rate_cache WHERE fetched_at < ?', [now - 3 * 86_400])
  }
  return fresh
}

/** Books the courier once per order, even if the button is tapped twice or in two places. */
export function bookPickup(orderId) {
  const busy = () => { throw new Error('This order is already being booked. Check again in a moment.') }
  return withLock(`mc_ship_${orderId}`, 20, busy, async (conn) => {
    const order = await orderById(orderId, conn)
    if (!order) throw new Error('Order not found.')
    if (!isPaidFor(order)) throw new Error('This order is not paid yet, so it cannot be shipped.')
    if (!['confirmed', 'ready_to_pickup'].includes(order.status)) throw new Error(`This order is ${order.status.replaceAll('_', ' ')}, so a pickup cannot be booked.`)
    const alreadyScheduled = order.pickupStatus === 'scheduled' && Boolean(order.awbCode)
    const booked = await dispatchShiprocketPickup(env, order, (step) => (step.shiprocketShipmentId
      ? run('UPDATE orders SET shiprocket_order_id = ?, shiprocket_shipment_id = ? WHERE id = ?', [step.shiprocketOrderId, step.shiprocketShipmentId, orderId], conn)
      : run('UPDATE orders SET awb_code = ?, courier_name = ? WHERE id = ?', [step.awbCode, step.courierName, orderId], conn)))
    await run("UPDATE orders SET pickup_status = ?, pickup_scheduled_date = ?, label_url = ?, status = 'ready_to_pickup' WHERE id = ?", [booked.pickupStatus, booked.pickupScheduledDate, booked.labelUrl, orderId], conn)
    return { ...booked, alreadyScheduled }
  })
}

/** Tells the owner and the customer about a pickup that was just booked. */
export async function announcePickup(orderId, booked) {
  await quietly('owner pickup reply', () => sendOwnerText(env, [
    'Pickup Scheduled with Delivery Partner!',
    `Order: #${booked.orderNumber}`,
    `Courier: ${booked.courierName || 'Assigned'}`,
    `AWB Tracking: ${booked.awbCode}`,
    `Pickup Date: ${booked.pickupScheduledDate || 'Next available slot'}`,
    ...(booked.labelUrl ? [`Shipping Label PDF: ${booked.labelUrl}`] : []),
  ].join('\n')))
  const order = await orderById(orderId)
  const link = orderLink(order.orderNumber)
  await quietly('customer pickup WhatsApp', () => sendCustomerOrderWhatsApp(env, order, link, 'ready_to_pickup'))
  await quietly('customer pickup email', () => sendCustomerOrderEmail(env, order, link, 'ready_to_pickup'))
}

/** GET: one order or my orders. POST: someone who ordered as a guest keeps the order in their account. */
export async function orders({ req, query, body }) {
  if (!['GET', 'POST'].includes(req.method)) fail('Method not allowed', 405)
  const me = await currentUser(req)

  if (req.method === 'POST') {
    if (body.action !== 'claim-order') fail('Unknown action.')
    if (!me) fail('Please sign in first.', 401)
    const number = text(body.order)
    if (!same(receiptToken(number), text(body.token))) fail('Open the order from your receipt link and try again.', 403)
    const claimed = await run('UPDATE orders SET user_id = ? WHERE order_number = ? AND user_id IS NULL', [me.id, number])
    if (claimed.affectedRows !== 1) fail('This order is already saved to an account.', 409)
    return { ok: true }
  }

  const isAdmin = me?.role === 'admin'
  const shape = (order) => (isAdmin ? { ...order, receiptToken: receiptToken(order.orderNumber) } : orderForCustomer(order))
  const number = text(query.order)
  if (number) {
    const order = await orderByNumber(number)
    if (!order) fail('Order not found.', 404)
    const hasToken = Boolean(text(query.token)) && same(receiptToken(order.orderNumber), text(query.token))
    // Only a number proven by WhatsApp OTP counts as the buyer's own.
    const isOwner = Boolean(me) && (order.userId === me.id || (Boolean(me.verified_phone) && me.verified_phone === order.phone))
    if (!isAdmin && !isOwner && !hasToken) fail('Please sign in to view this order.', 403)
    let tracking = null
    if (query.track && order.awbCode) tracking = await trackShiprocketAwb(env, order.awbCode).catch(() => ({ available: false }))
    return { order: shape(order), tracking, canAdmin: isAdmin, canClaim: Boolean(me) && !isAdmin && hasToken && !isOwner && !order.userId }
  }
  if (!me) fail('Please sign in to view your orders.', 401)
  const rows = await all('SELECT * FROM orders WHERE user_id = ? OR phone = ? ORDER BY id DESC LIMIT 50', [me.id, me.verified_phone || null])
  return { orders: rows.map((r) => shape(toOrder(r))) }
}

export async function shippingRate({ req, body }) {
  if (req.method !== 'POST') fail('Method not allowed', 405)
  const pin = text(body.deliveryPostcode)
  if (!isValidPincode(pin)) fail('Enter a valid 6-digit Indian PIN code.')
  const items = Array.isArray(body.items) ? body.items.slice(0, 200).filter((it) => text(it?.sku)) : []
  if (items.length === 0) fail('Your snackBox is empty.')

  const settings = await shippingSettings()
  const known = await activeProducts([...new Set(items.map((it) => text(it.sku)))])
  const rows = items.map((it) => ({ ...known.get(text(it.sku)), qty: Math.min(50, whole(it.qty)) })).filter((r) => r.sku && r.qty > 0)
  if (rows.length === 0) fail('No matching snacks found in catalogue.')
  const subtotal = rows.reduce((sum, r) => sum + (r.price || 0) * r.qty, 0)
  const metrics = parcel(rows, settings.packagingTareGrams)

  let rate
  try {
    rate = await courierRate(settings, pin, metrics, settings.codEnabled && body.cod)
  } catch (err) {
    if (err.message === 'SHIPROCKET_NOT_CONFIGURED') fail(undefined, 503, { serviceable: null, unconfigured: true, message: 'Live courier rates are not configured yet. Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD on the server.' })
    console.error('Mama Coco courier rate:', err.message)
    fail('Could not fetch live courier rate right now. Please try again shortly.', 502, { serviceable: null })
  }
  const weights = { appliedWeightKg: metrics.appliedWeightKg, actualWeightKg: metrics.actualWeightKg, volumetricWeightKg: metrics.volumetricWeightKg }
  if (!rate.serviceable) return { serviceable: false, message: `Sorry, courier delivery is not available to PIN ${pin} right now.`, ...weights }
  const threshold = settings.freeShippingThreshold
  const free = threshold > 0 && subtotal >= threshold
  return {
    serviceable: true,
    rate: free ? 0 : rate.rate,
    baseRate: rate.rate,
    freeShippingApplied: free,
    freeShippingThreshold: threshold,
    courierName: rate.courierName,
    etd: rate.etd,
    estimatedDays: rate.estimatedDays,
    ...weights,
    dimensions: metrics.dimensions,
    codEnabled: settings.codEnabled,
  }
}
