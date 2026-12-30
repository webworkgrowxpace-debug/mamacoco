// Server-only Customer Email Order Notification helper for Mama Coco.

import tls from 'node:tls'
import net from 'node:net'

export function isEmailConfigured(env) {
  return Boolean((env.SMTP_HOST || '').trim() && (env.SMTP_USER || '').trim() && (env.SMTP_PASS || '').trim())
}

function escapeHtml(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function renderOrderEmailHtml(order, orderUrl, headline, intro, reviewLinks = []) {
  const rows = (order.items || []).map((it) => {
    const lineTotal = Number(it.price || 0) * Number(it.qty || 1)
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #eadfd2;">${escapeHtml(it.name)} (${escapeHtml(it.weight)}) &times; ${it.qty}</td><td style="padding:8px 0;border-bottom:1px solid #eadfd2;text-align:right;font-weight:600;">&#8377;${lineTotal}</td></tr>`
  }).join('')
  const shipFee = Number(order.shippingFee ?? 0)
  const grand = Number(order.grandTotal ?? (Number(order.subtotal || 0) + shipFee))
  const payLabel = order.paymentMode === 'cod'
    ? 'Cash on Delivery (COD)'
    : `Paid via Razorpay${order.razorpayPaymentId ? ` (${order.razorpayPaymentId})` : ''}`
  const addressLine = [order.address, order.town, order.state || 'Kerala', `PIN ${order.pin}`].filter(Boolean).join(', ')
  const trackingBlock = order.awbCode
    ? `<div style="background:#e8f5ec;color:#14532d;padding:12px 14px;border-radius:6px;margin:16px 0;font-size:14px;"><strong>Courier:</strong> ${escapeHtml(order.courierName || 'Shiprocket')} &middot; <strong>AWB:</strong> ${escapeHtml(order.awbCode)}</div>`
    : ''

  const reviewBlock = reviewLinks.length > 0
    ? `<div style="background:#fffaf0;border:2px solid #2a120a;border-radius:8px;padding:16px;margin:18px 0;">
<p style="margin:0 0 10px;font-size:14px;font-weight:700;color:#2a120a;">How were your Mama Coco snacks? Leave a verified review:</p>
${reviewLinks.map((r) => `<p style="margin:6px 0;"><a href="${escapeHtml(r.url)}" style="color:#d2522a;font-weight:700;text-decoration:underline;">&#9733; Review ${escapeHtml(r.name)}</a></p>`).join('')}
</div>`
    : ''

  return `<!doctype html><html><body style="margin:0;padding:24px;background:#fff3dd;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#2a120a;">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:2px solid #2a120a;border-radius:10px;padding:28px;">
<p style="margin:0 0 6px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#7a4d35;">Mama Coco · Homemade With Love</p>
<h1 style="margin:0 0 10px;font-size:24px;">${escapeHtml(headline)}</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#5a2a16;">${escapeHtml(intro)}</p>
<p style="margin:0 0 12px;font-size:14px;"><strong>Order #:</strong> ${escapeHtml(order.orderNumber)}<br><strong>Payment:</strong> ${escapeHtml(payLabel)}<br><strong>Deliver to:</strong> ${escapeHtml(addressLine)}</p>
${trackingBlock}
${reviewBlock}
<table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0;">
${rows}
<tr><td style="padding:8px 0;color:#6e5042;">Subtotal</td><td style="padding:8px 0;text-align:right;">&#8377;${order.subtotal}</td></tr>
<tr><td style="padding:8px 0;color:#6e5042;">Delivery fee</td><td style="padding:8px 0;text-align:right;">${shipFee === 0 ? 'Free' : `&#8377;${shipFee}`}</td></tr>
<tr><td style="padding:10px 0;border-top:2px solid #2a120a;font-size:16px;font-weight:700;">Total</td><td style="padding:10px 0;border-top:2px solid #2a120a;text-align:right;font-size:16px;font-weight:700;">&#8377;${grand}</td></tr>
</table>
<p style="margin:22px 0 0;"><a href="${escapeHtml(orderUrl)}" style="display:inline-block;background:#5a2a16;color:#fff3dd;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:700;font-size:14px;">View Order &amp; Track Parcel</a></p>
</div></body></html>`
}

function sendViaSmtp(env, toEmail, subject, htmlBody) {
  return new Promise((resolve) => {
    const host = (env.SMTP_HOST || '').trim()
    const port = Number(env.SMTP_PORT || 465)
    const user = (env.SMTP_USER || '').trim()
    const pass = env.SMTP_PASS || ''
    const fromEmail = (env.MAIL_FROM || user || 'info@mamacocofoods.com').trim()
    const fromName = (env.MAIL_FROM_NAME || 'Mama Coco').trim()

    const socket = port === 465
      ? tls.connect({ host, port, servername: host, timeout: 8000 })
      : net.connect({ host, port, timeout: 8000 })

    let buf = ''
    let step = 0
    let done = false
    const finish = (result) => {
      if (done) return
      done = true
      try { socket.end() } catch { /* ignore */ }
      resolve(result)
    }

    const base64Body = Buffer.from(htmlBody, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n')
    const rawMsg = [
      `Date: ${new Date().toUTCString()}`,
      `From: =?UTF-8?B?${Buffer.from(fromName).toString('base64')}?= <${fromEmail}>`,
      `To: <${toEmail}>`,
      `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      base64Body,
      '.',
    ].join('\r\n')

    const commands = [
      'EHLO mamacoco-foods.com',
      'AUTH LOGIN',
      Buffer.from(user).toString('base64'),
      Buffer.from(pass).toString('base64'),
      `MAIL FROM:<${fromEmail}>`,
      `RCPT TO:<${toEmail}>`,
      'DATA',
      rawMsg,
      'QUIT',
    ]

    socket.on('timeout', () => finish({ ok: false, error: 'SMTP timeout' }))
    socket.on('error', (err) => finish({ ok: false, error: err.message }))
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      const lines = buf.split('\r\n')
      buf = lines.pop() || ''
      const lastComplete = lines.filter((l) => l.length >= 4 && l[3] === ' ').pop()
      if (!lastComplete) return
      const code = Number(lastComplete.slice(0, 3))
      if (code >= 400) return finish({ ok: false, error: `SMTP ${code}: ${lastComplete}` })
      if (step >= commands.length) return finish({ ok: true, via: 'smtp' })
      socket.write(commands[step++] + '\r\n')
      if (step === commands.length) finish({ ok: true, via: 'smtp' })
    })
  })
}

/** The 6-digit code that proves an email address when an account is created. */
export async function sendSignupCodeEmail(env, email, code) {
  if (!isEmailConfigured(env)) return { ok: false, unconfigured: true, error: 'Email is not configured.' }
  return sendViaSmtp(env, email, `${code} is your Mama Coco code`, `<!doctype html><html><body style="margin:0;padding:24px;background:#fff3dd;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#2a120a;">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:2px solid #2a120a;border-radius:10px;padding:28px;">
<h1 style="margin:0 0 10px;font-size:22px;">Your Mama Coco code</h1>
<p style="margin:0 0 14px;font-size:32px;font-weight:700;letter-spacing:0.2em;">${code}</p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#5a2a16;">Enter it on the website to create your account. It works for 5 minutes. If you did not ask for it, ignore this email.</p>
</div></body></html>`)
}

export async function sendCustomerOrderEmail(env, order, orderUrl, event = 'confirmed', reviewLinks = []) {
  const email = String(order.email || '').trim()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.toLowerCase().endsWith('@phone.mamacoco.in')) {
    return { ok: false, skipped: true }
  }
  if (!isEmailConfigured(env)) return { ok: false, unconfigured: true }

  let subject = `Order Confirmed: Mama Coco #${order.orderNumber}`
  let headline = 'Thank you — your Mama Coco order is confirmed!'
  let intro = `Hi ${order.customerName}, we received your order #${order.orderNumber} and will pack it fresh in Chelamattom, Perumbavoor.`
  if (event === 'ready_to_pickup' || event === 'shipped') {
    subject = `Your Mama Coco order #${order.orderNumber} is scheduled for courier pickup!`
    headline = 'Your snackBox is packed & scheduled for pickup'
    intro = `Hi ${order.customerName}, your Mama Coco order #${order.orderNumber} is ready with our delivery partner. Track it live below.`
  } else if (event === 'delivered') {
    subject = `Delivered: Your Mama Coco order #${order.orderNumber} — share your review!`
    headline = 'Your Mama Coco snackBox has been delivered'
    intro = `Hi ${order.customerName}, hope every bite feels homemade with love! We would love to hear your review.`
  }

  return sendViaSmtp(env, email, subject, renderOrderEmailHtml(order, orderUrl, headline, intro, event === 'delivered' ? reviewLinks : []))
}
