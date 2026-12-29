// Server-only Meta WhatsApp Cloud API helper for Mama Coco.
import fs from 'node:fs'
import path from 'node:path'

const USAGE_FILE = path.join(process.cwd(), 'data', 'whatsapp-usage.local')
const thisMonth = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 7) // India time

function readUsage() {
  try { return JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8')) } catch { return {} }
}

function countMessage(month, by) {
  const usage = readUsage()
  usage[month] = Math.max(0, (usage[month] || 0) + by)
  fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true })
  fs.writeFileSync(USAGE_FILE, JSON.stringify(usage))
}

// Where the monthly count is kept: a file on a PC, the database on the live site.
let counter = {
  sent: (month) => readUsage()[month] || 0,
  reserve: (month, limit) => {
    if ((readUsage()[month] || 0) >= limit) return false
    countMessage(month, 1)
    return true
  },
  release: (month) => countMessage(month, -1),
}
export function setMessageCounter(other) { counter = other }

const monthlyLimit = (env) => {
  const limit = String(env.WHATSAPP_MONTHLY_LIMIT || '').trim()
  return /^\d+$/.test(limit) ? Number(limit) : 1000
}

/** Most messages the site may send in one calendar month, and how many it has sent. */
export async function whatsAppUsage(env) {
  return { sent: await counter.sent(thisMonth()), limit: monthlyLimit(env) }
}

export function isWhatsAppConfigured(env) {
  return Boolean(
    (env.WHATSAPP_ACCESS_TOKEN || '').trim()
    && (env.WHATSAPP_PHONE_NUMBER_ID || '').trim()
    && (env.OWNER_WHATSAPP_NUMBER || '').trim(),
  )
}

async function graphPost(env, payload) {
  const token = (env.WHATSAPP_ACCESS_TOKEN || '').trim()
  const phoneId = (env.WHATSAPP_PHONE_NUMBER_ID || '').trim()
  if (!token || !phoneId) {
    return { ok: false, unconfigured: true, error: 'Add WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, and OWNER_WHATSAPP_NUMBER in .env' }
  }
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`
  const month = thisMonth()
  const limit = monthlyLimit(env)
  // No count, no message: if counting fails nothing is sent, so the limit always holds.
  let allowed
  try { allowed = await counter.reserve(month, limit) } catch (err) {
    console.error('Mama Coco WhatsApp count:', err.message)
    return { ok: false, error: 'Could not check the monthly WhatsApp limit.' }
  }
  if (!allowed) return { ok: false, limitReached: true, error: `WhatsApp limit for this month reached (${limit} messages). It starts again on the 1st.` }
  let res
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    })
  } catch (err) {
    // Stays counted: Meta may have sent it even though no answer came back.
    return { ok: false, error: `WhatsApp request failed: ${err.message}` }
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    await counter.release(month)
    return { ok: false, status: res.status, error: data?.error?.message || `Meta WhatsApp API error (HTTP ${res.status})` }
  }
  return { ok: true, messageId: data?.messages?.[0]?.id || null }
}

export async function sendOwnerOrderAlert(env, order) {
  const ownerTo = String(env.OWNER_WHATSAPP_NUMBER || '917558888422').replace(/\D/g, '')
  if (!isWhatsAppConfigured(env) || !ownerTo) {
    return { ok: false, unconfigured: true, error: 'Add WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, and OWNER_WHATSAPP_NUMBER in .env' }
  }
  const itemsSummary = (order.items || []).map((it) => `${it.name} (${it.weight}) x${it.qty}`).join(', ')
  const paymentLabel = order.paymentMode === 'cod'
    ? 'Cash on Delivery (COD)'
    : `PAID via Razorpay${order.razorpayPaymentId ? ` (${order.razorpayPaymentId})` : ''}`
  const totalRs = `Rs.${order.grandTotal ?? order.subtotal ?? 0}`
  const addressLine = [order.address, order.town, `PIN ${order.pin}`].filter(Boolean).join(', ')
  const buttonPayload = `READY_PICKUP:${order.orderNumber}`
  const templateName = (env.WHATSAPP_ORDER_TEMPLATE || '').trim()

  const payload = templateName
    ? {
        messaging_product: 'whatsapp',
        to: ownerTo,
        type: 'template',
        template: {
          name: templateName,
          language: { code: 'en' },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: order.orderNumber },
                { type: 'text', text: `${order.customerName} (${order.phone || 'No phone'})` },
                { type: 'text', text: addressLine },
                { type: 'text', text: itemsSummary.slice(0, 200) },
                { type: 'text', text: `${totalRs} · ${paymentLabel}` },
              ],
            },
            { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: buttonPayload }] },
          ],
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: ownerTo,
        type: 'interactive',
        interactive: {
          type: 'button',
          header: { type: 'text', text: 'New Mama Coco Order Confirmed' },
          body: {
            text: [
              `Order #${order.orderNumber}`,
              `Payment: ${paymentLabel}`,
              `Total: ${totalRs} (Parcel: ${order.appliedWeightKg} kg)`,
              `Customer: ${order.customerName}${order.phone ? ` · ${order.phone}` : ''}`,
              `Address: ${addressLine}`,
              `Snacks: ${itemsSummary}`,
              order.courierName ? `Courier: ${order.courierName}` : null,
              order.giftTag ? `Gift hamper: ${order.giftTag}` : null,
              order.note ? `Note: ${order.note}` : null,
            ].filter(Boolean).join('\n').slice(0, 1000),
          },
          footer: { text: 'Pack the snackBox & tap below to notify Shiprocket' },
          action: { buttons: [{ type: 'reply', reply: { id: buttonPayload, title: 'Ready to Pick Up' } }] },
        },
      }
  return graphPost(env, payload)
}

export async function sendOwnerText(env, text) {
  const ownerTo = String(env.OWNER_WHATSAPP_NUMBER || '917558888422').replace(/\D/g, '')
  if (!isWhatsAppConfigured(env) || !ownerTo) return { ok: false, unconfigured: true }
  return graphPost(env, { messaging_product: 'whatsapp', to: ownerTo, type: 'text', text: { preview_url: true, body: text } })
}

export async function sendWhatsAppLoginOtp(env, phone10, otp) {
  if (!(env.WHATSAPP_ACCESS_TOKEN || '').trim() || !(env.WHATSAPP_PHONE_NUMBER_ID || '').trim()) {
    return { ok: false, unconfigured: true, error: 'WhatsApp Cloud API credentials are not configured in .env' }
  }
  const to = `91${String(phone10).replace(/\D/g, '')}`
  const templateName = (env.WHATSAPP_OTP_TEMPLATE || '').trim()
  const payload = templateName
    ? {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: 'en' },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: otp }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: otp }] },
          ],
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { preview_url: false, body: `Your Mama Coco login OTP is *${otp}*. Valid for 5 minutes. Do not share this code with anyone.` },
      }
  return graphPost(env, payload)
}

export function buildDeliveredReviewMessage(order, orderUrl, reviewLinks = []) {
  const name = order.customerName || 'Customer'
  const lines = [
    `Hi ${name}, your Mama Coco snackBox #${order.orderNumber} has been delivered! 🍪💛`,
    '',
    'Hope every bite feels homemade with love! Could you take 30 seconds to share a quick verified review?',
  ]
  if (reviewLinks.length > 0) {
    lines.push('')
    for (const item of reviewLinks) {
      lines.push(`⭐ Review ${item.name}:`)
      lines.push(item.url)
    }
    lines.push('')
    lines.push('(Sign in with your order phone number to post your verified review.)')
  }
  lines.push(`Order receipt: ${orderUrl}`)
  return lines.join('\n')
}

export function buildDeliveredReviewWaUrl(order, orderUrl, reviewLinks = []) {
  const digits = String(order.phone || '').replace(/\D/g, '').slice(-10)
  if (!/^[6-9]\d{9}$/.test(digits)) return null
  const text = buildDeliveredReviewMessage(order, orderUrl, reviewLinks)
  return `https://wa.me/91${digits}?text=${encodeURIComponent(text)}`
}

export async function sendCustomerOrderWhatsApp(env, order, orderUrl, event = 'confirmed', reviewLinks = []) {
  const digits = String(order.phone || '').replace(/\D/g, '').slice(-10)
  const validPhone = /^[6-9]\d{9}$/.test(digits)
  const reviewWaUrl = event === 'delivered' && validPhone ? buildDeliveredReviewWaUrl(order, orderUrl, reviewLinks) : null
  if (!(env.WHATSAPP_ACCESS_TOKEN || '').trim() || !(env.WHATSAPP_PHONE_NUMBER_ID || '').trim()) {
    return { ok: false, unconfigured: true, waUrl: reviewWaUrl }
  }
  if (!validPhone) return { ok: false, skipped: true }
  const to = `91${digits}`
  const sendTemplate = (name, values) => graphPost(env, {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: { name, language: { code: 'en' }, components: [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text: String(text) })) }] },
  })
  const customer = order.customerName || 'Customer'
  const totalRs = `Rs.${order.grandTotal ?? order.subtotal ?? 0}`
  const payLabel = order.paymentMode === 'cod' ? 'Cash on Delivery' : 'Paid via Razorpay'

  if (event === 'ready_to_pickup' || event === 'shipped') {
    const courier = order.courierName || 'Courier Partner'
    const awb = order.awbCode || 'Pending'
    const shippedTpl = (env.WHATSAPP_CUSTOMER_SHIPPED_TEMPLATE || '').trim()
    if (shippedTpl) return sendTemplate(shippedTpl, [customer, order.orderNumber, courier, awb, orderUrl])
    return graphPost(env, {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { preview_url: true, body: `Hi ${order.customerName}, your Mama Coco order #${order.orderNumber} is packed and scheduled for pickup!\nCourier: ${courier}\nAWB Tracking: ${awb}\nTrack order: ${orderUrl}` },
    })
  }
  if (event === 'delivered') {
    const tpl = (env.WHATSAPP_CUSTOMER_REVIEW_TEMPLATE || '').trim()
    const primaryReviewUrl = reviewLinks[0]?.url || orderUrl
    if (tpl) {
      const res = await sendTemplate(tpl, [customer, order.orderNumber, primaryReviewUrl])
      return { ...res, waUrl: reviewWaUrl }
    }
    const res = await graphPost(env, {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { preview_url: true, body: buildDeliveredReviewMessage(order, orderUrl, reviewLinks) },
    })
    return { ...res, waUrl: reviewWaUrl }
  }
  const orderTpl = (env.WHATSAPP_CUSTOMER_ORDER_TEMPLATE || '').trim()
  if (orderTpl) return sendTemplate(orderTpl, [customer, order.orderNumber, `${totalRs} (${payLabel})`, orderUrl])
  return graphPost(env, {
    messaging_product: 'whatsapp',
    to,
    type: 'text',
    text: { preview_url: true, body: `Hi ${order.customerName}, thank you for your Mama Coco order #${order.orderNumber}!\nTotal: ${totalRs} (${payLabel})\nWe will pack your snacks fresh and update you as soon as pickup is scheduled.\nView order details: ${orderUrl}` },
  })
}
