// Calls from Razorpay (payment arrived) and Meta (the owner tapped "Ready to Pick Up").
import { sendOwnerText } from '../whatsapp.js'
import { Reply, env, fail, hmac, same, setting, text } from './core.js'
import { announcePickup, bookPickup, markPaid, notifyConfirmed, orderByNumber, orderByRazorpayId } from './orders.js'

export async function razorpayWebhook({ req, raw, body }) {
  if (req.method !== 'POST') fail('Method not allowed', 405)
  const secret = setting('RAZORPAY_WEBHOOK_SECRET')
  if (!secret) fail('RAZORPAY_WEBHOOK_SECRET is not configured.', 500)
  if (!same(hmac(secret, raw), req.headers['x-razorpay-signature'] || '')) fail('Invalid webhook signature.', 403)
  const payment = body.payload?.payment?.entity
  if (body.event !== 'payment.captured' || !text(payment?.order_id)) return { ok: true }
  const found = await orderByRazorpayId(text(payment.order_id))
  if (!found) return { ok: true }
  const order = await markPaid(found, text(payment.id))
  throw new Reply({ ok: true }, 200, () => notifyConfirmed(order))
}

async function pickupTapped(orderNumber) {
  const order = await orderByNumber(orderNumber)
  if (!order) return sendOwnerText(env, `Order ${orderNumber} was not found in Mama Coco database.`)
  const already = (o) => sendOwnerText(env, `Pickup is ALREADY scheduled for #${orderNumber}.\nCourier: ${o.courierName}\nAWB: ${o.awbCode}`)
  if (order.pickupStatus === 'scheduled' && order.awbCode) return already(order)
  try {
    const booked = await bookPickup(order.id)
    return booked.alreadyScheduled ? null : await announcePickup(order.id, booked)
  } catch (err) {
    console.error('Mama Coco pickup from WhatsApp:', err.message)
    return sendOwnerText(env, `Could not schedule Shiprocket pickup for #${orderNumber}:\n${err.message}`)
  }
}

export async function whatsappWebhook({ req, query, raw, body }) {
  if (req.method === 'GET') {
    const expected = setting('WHATSAPP_VERIFY_TOKEN')
    if (query['hub.mode'] === 'subscribe' && expected && same(expected, text(query['hub.verify_token']))) throw new Reply(text(query['hub.challenge']).slice(0, 200))
    throw new Reply('Forbidden', 403)
  }
  if (req.method !== 'POST') fail('Method not allowed', 405)
  const secret = setting('WHATSAPP_APP_SECRET')
  if (!secret) fail('WHATSAPP_APP_SECRET is not configured.', 503)
  if (!same(`sha256=${hmac(secret, raw)}`, req.headers['x-hub-signature-256'] || '')) fail('Invalid webhook signature.', 403)

  const owner = setting('OWNER_WHATSAPP_NUMBER', '917558888422').replace(/\D/g, '').slice(-10)
  const list = (v) => (Array.isArray(v) ? v : [])
  const messages = list(body.entry).flatMap((e) => list(e?.changes)).flatMap((c) => list(c?.value?.messages))
  const taps = messages
    .filter((m) => String(m?.from || '').replace(/\D/g, '').endsWith(owner))
    .map((m) => String(m.interactive?.button_reply?.id || m.button?.payload || ''))
    .filter((id) => id.startsWith('READY_PICKUP:'))
    .map((id) => id.slice('READY_PICKUP:'.length).trim())
    .filter(Boolean)
  // Meta repeats a call that is not answered quickly, so answer first and book after.
  throw new Reply({ ok: true }, 200, async () => { for (const number of taps) await pickupTapped(number) })
}
