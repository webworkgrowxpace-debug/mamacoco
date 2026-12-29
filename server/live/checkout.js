// Placing an order: cash on delivery, or Razorpay. Prices always come from the database.
import { isValidPincode } from '../../src/lib/shipping.js'
import { currentUser } from './auth.js'
import { Reply, fail, hmac, isEmail, isMobile, phone10, same, setting, text, whole } from './core.js'
import { isDuplicate, one, run, shippingSettings } from './db.js'
import { activeProducts, courierRate, markPaid, newOrderNumber, notifyConfirmed, orderById, orderByRazorpayId, orderForCustomer, parcel, toOrder } from './orders.js'

const MAX_QTY = 50

async function createRazorpayOrder(amountPaise, receipt, notes) {
  const keyId = setting('RAZORPAY_KEY_ID')
  const secret = setting('RAZORPAY_KEY_SECRET')
  if (!keyId || !secret) fail('Online payment is not available right now.', 503, { unconfigured: true })
  try {
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
      signal: AbortSignal.timeout(10_000),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.id) throw new Error(data.error?.description || `HTTP ${res.status}`)
    return String(data.id)
  } catch (err) {
    console.error('Mama Coco Razorpay:', err.message)
    return fail('Online payment could not be started. Nothing was charged. Please try again.', 502)
  }
}

// Anything we cannot sell exactly as asked is refused; it is never quietly dropped or reduced.
async function priceCart(items, pin, isCod) {
  const wanted = new Map()
  for (const it of Array.isArray(items) ? items.slice(0, 200) : []) {
    const sku = typeof it?.sku === 'string' ? it.sku.trim() : ''
    const qty = whole(it?.qty)
    if (sku && qty > 0) wanted.set(sku, (wanted.get(sku) || 0) + qty)
  }
  if (wanted.size === 0) fail('Your snackBox is empty.')

  const [known, settings] = await Promise.all([activeProducts([...wanted.keys()]), shippingSettings()])
  const rows = []
  for (const [sku, qty] of wanted) {
    const p = known.get(sku)
    if (!p) fail('A snack in your snackBox is no longer sold. Please remove it and try again.', 400, { cartChanged: true })
    const label = `${p.name} (${p.weight_label})`
    if (!p.in_stock) fail(`${label} is currently out of stock.`, 400, { cartChanged: true })
    if (p.price === null) fail(`${p.name} does not have an online price yet.`, 400, { cartChanged: true })
    if (qty > MAX_QTY) fail(`You can order up to ${MAX_QTY} packs of ${label} online. For more, message us on WhatsApp.`)
    rows.push({ ...p, qty })
  }
  const subtotal = rows.reduce((sum, p) => sum + p.price * p.qty, 0)
  if (subtotal <= 0) fail('No valid priced snacks in your snackBox.')
  const metrics = parcel(rows, settings.packagingTareGrams)

  let courier
  try {
    courier = await courierRate(settings, pin, metrics, isCod)
  } catch (err) {
    if (err.message !== 'SHIPROCKET_NOT_CONFIGURED') {
      console.error('Mama Coco courier rate:', err.message)
      fail(`We could not check the delivery fee for PIN ${pin} just now. Please try again in a minute. Your snackBox is saved.`, 502)
    }
    courier = { serviceable: true, rate: 0, courierName: 'Standard Courier' }
  }
  if (!courier.serviceable) fail(`Courier delivery is not serviceable to PIN ${pin}.`)
  const free = settings.freeShippingThreshold > 0 && subtotal >= settings.freeShippingThreshold
  const shippingFee = free ? 0 : courier.rate
  return {
    snapshot: rows.map((p) => ({ sku: p.sku, name: p.name, weight: p.weight_label, qty: p.qty, price: p.price, weightGrams: p.weight_grams })),
    subtotal, shippingFee, grandTotal: subtotal + shippingFee, courier, metrics,
  }
}

function customerDetails(body) {
  const c = { phone: phone10(body.phone) }
  for (const key of ['name', 'email', 'address', 'town', 'state', 'pin', 'gift', 'note']) c[key] = text(body[key])
  c.state ||= 'Kerala'
  if (c.name.length < 2) fail('Please enter your full name.')
  if (!isMobile(c.phone)) fail('Please enter a valid 10-digit mobile number.')
  if (c.address.length < 5) fail('Please enter your house/street delivery address.')
  if (c.town.length < 2) fail('Please enter your town or city.')
  if (!isValidPincode(c.pin)) fail('Please enter a valid 6-digit PIN code.')
  if (c.email && !isEmail(c.email)) fail('Please enter a valid email address.')
  for (const [what, value, max] of [['name', c.name, 120], ['address', c.address, 500], ['town', c.town, 120], ['state', c.state, 80], ['gift message', c.gift, 160], ['note', c.note, 1000]]) {
    if (value.length > max) fail(`Please shorten your ${what} (up to ${max} characters).`)
  }
  return c
}

const razorpayStart = (order) => ({
  ok: true,
  orderNumber: order.orderNumber,
  razorpayOrderId: order.razorpayOrderId,
  amountPaise: order.grandTotal * 100,
  currency: 'INR',
  keyId: setting('RAZORPAY_KEY_ID'),
  subtotal: order.subtotal,
  shippingFee: order.shippingFee,
  grandTotal: order.grandTotal,
  courierName: order.courierName,
  etd: order.estimatedEtd,
})

async function placeOrder(req, body, mode) {
  const isCod = mode === 'cod'
  if (isCod && !(await shippingSettings()).codEnabled) fail('Cash on Delivery is currently disabled.')
  const c = customerDetails(body)
  const requestId = /^[A-Za-z0-9-]{8,64}$/.test(text(body.requestId)) ? text(body.requestId) : null

  // The order an earlier tap of the same button already made, if any.
  const answerRepeat = async () => {
    if (!requestId) return
    const row = await one('SELECT * FROM orders WHERE request_id = ? AND phone = ? AND payment_mode = ? LIMIT 1', [requestId, c.phone, mode])
    if (!row) return
    const order = toOrder(row)
    if (isCod) throw new Reply({ ok: true, order: orderForCustomer(order) })
    if (order.paymentStatus === 'paid') throw new Reply({ ok: true, alreadyPaid: true, order: orderForCustomer(order) })
    if (order.status === 'pending') throw new Reply(razorpayStart(order))
    fail('This order was closed. Please refresh the page and order again.', 409)
  }
  await answerRepeat()

  const me = await currentUser(req)
  const cart = await priceCart(body.items, c.pin, isCod)
  // The buyer must agree to the exact total. If it moved since the page loaded, say so instead of charging it.
  const expected = body.expectedTotal
  if (expected !== undefined && expected !== null && expected !== '' && Number.isFinite(Number(expected)) && whole(expected) !== cart.grandTotal) {
    fail(`The total is now ₹${cart.grandTotal}. Please check it and confirm again.`, 409, { cartChanged: true, grandTotal: cart.grandTotal })
  }

  const orderNumber = await newOrderNumber()
  const razorpayOrderId = isCod ? null : await createRazorpayOrder(cart.grandTotal * 100, orderNumber, { order_number: orderNumber, customer_name: c.name, pin: c.pin })
  const { length, breadth, height } = cart.metrics.dimensions
  const row = {
    order_number: orderNumber, request_id: requestId, user_id: me?.id ?? null, customer_name: c.name, email: c.email, phone: c.phone,
    address: c.address, town: c.town, state: c.state, pin: c.pin, gift_tag: c.gift, note: c.note,
    items_json: JSON.stringify(cart.snapshot), subtotal: cart.subtotal, shipping_fee: cart.shippingFee,
    courier_company_id: cart.courier.courierCompanyId ?? null, courier_name: cart.courier.courierName ?? null, estimated_etd: cart.courier.etd ?? null,
    applied_weight_kg: cart.metrics.appliedWeightKg, parcel_length_cm: length, parcel_breadth_cm: breadth, parcel_height_cm: height,
    payment_mode: mode, payment_status: isCod ? 'cod_confirmed' : 'pending', razorpay_order_id: razorpayOrderId,
    grand_total: cart.grandTotal, status: isCod ? 'confirmed' : 'pending',
  }
  let order
  try {
    const columns = Object.keys(row)
    const saved = await run(`INSERT INTO orders (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(row))
    order = await orderById(saved.insertId)
  } catch (err) {
    if (isDuplicate(err)) await answerRepeat()
    throw err
  }
  if (!isCod) return razorpayStart(order)
  throw new Reply({ ok: true, order: orderForCustomer(order) }, 201, () => notifyConfirmed(order))
}

async function verifyPayment(body) {
  const [orderNumber, orderId, paymentId, signature] = ['orderNumber', 'razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature'].map((k) => text(body[k]))
  if (!orderId || !paymentId || !signature) fail('Missing Razorpay verification fields.')
  const secret = setting('RAZORPAY_KEY_SECRET')
  if (!secret) fail('Razorpay secret not configured.', 500)
  if (!same(hmac(secret, `${orderId}|${paymentId}`), signature)) fail('Payment signature verification failed.')

  // Only the Razorpay order that was paid decides which order is paid. Never trust the order number sent along.
  const found = await orderByRazorpayId(orderId)
  if (!found || (orderNumber && found.orderNumber !== orderNumber)) fail('Order record not found.', 404)
  const order = await markPaid(found, paymentId, signature)
  throw new Reply({ ok: true, order: orderForCustomer(order) }, 200, () => notifyConfirmed(order))
}

export async function checkout({ req, body }) {
  if (req.method !== 'POST') fail('Method not allowed', 405)
  if (body.action === 'place-cod-order') return placeOrder(req, body, 'cod')
  if (body.action === 'create-razorpay-order') return placeOrder(req, body, 'prepaid')
  if (body.action === 'verify-razorpay-payment') return verifyPayment(body)
  return fail('Unknown checkout action.')
}
