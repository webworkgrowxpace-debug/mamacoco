import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useCatalog } from '../lib/catalogStore'
import { rupees, whatsappUrl } from '../lib/order'
import { Link } from '../lib/router'
import { Pack } from '../ui/Pack'

const STEPS = [
  ['pending', 'Order Placed'],
  ['confirmed', 'Confirmed'],
  ['ready_to_pickup', 'Ready to Pick Up'],
  ['shipped', 'Shipped'],
  ['delivered', 'Delivered'],
]

export function OrderPage({ orderNumber, search }) {
  const { user, isAdmin } = useAuth()
  const { byId } = useCatalog()
  const [order, setOrder] = useState(null)
  const [tracking, setTracking] = useState(null)
  const [canAdmin, setCanAdmin] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [reviewWaUrl, setReviewWaUrl] = useState(null)
  const [busy, setBusy] = useState(false)
  const [canClaim, setCanClaim] = useState(false)

  const token = useMemo(() => new URLSearchParams(search).get('token') || '', [search])

  const loadOrder = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({ order: orderNumber, track: '1' })
      if (token) qs.set('token', token)
      const res = await fetch(`/api/orders.php?${qs.toString()}`, { credentials: 'same-origin' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not load order.')
      setOrder(data.order)
      setTracking(data.tracking || null)
      setCanAdmin(Boolean(data.canAdmin))
      setCanClaim(Boolean(data.canClaim))
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }, [orderNumber, token])

  useEffect(() => { loadOrder() }, [loadOrder, user?.id])

  const claimOrder = async () => {
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/orders.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'claim-order', order: orderNumber, token }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save this order to your account.')
      await loadOrder()
      setNotice('Saved to your account. You will find it under My orders.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  const adminAction = async (payload, okMsg) => {
    setBusy(true); setError(null); setNotice(null)
    try {
      const res = await fetch('/api/admin.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Action failed.')
      if (data.reviewWaUrl) setReviewWaUrl(data.reviewWaUrl)
      if (data.warning) {
        setNotice(data.warning)
      } else if (payload.action === 'update-order-status' && payload.status === 'delivered') {
        if (data.reviewWhatsapp?.ok) {
          setNotice('Order marked delivered · Review link sent to customer on WhatsApp!')
        } else if (data.reviewWaUrl) {
          setNotice('Order marked delivered · WhatsApp API is not configured yet — tap "Open Customer WA Review Msg" below to send the review link.')
        } else {
          setNotice(okMsg || 'Order marked delivered.')
        }
      } else if (payload.action === 'send-review-whatsapp') {
        if (data.sent) {
          setNotice('Review link message sent to customer on WhatsApp!')
        } else if (data.reviewWaUrl) {
          window.open(data.reviewWaUrl, '_blank', 'noopener,noreferrer')
          setNotice('Opened WhatsApp with pre-filled review links for the customer.')
        } else {
          setNotice(data.error || 'Customer phone number is missing for WhatsApp.')
        }
      } else {
        setNotice(okMsg)
      }
      await loadOrder()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  if (loading) return <div className="mc-page"><p className="fine">Loading order #{orderNumber}…</p></div>
  if (!order) {
    return (
      <div className="mc-page mc-page-narrow">
        <div className="mc-card">
          <h1>Order #{orderNumber}</h1>
          <p className="mc-err" role="alert">{error || 'Order not found.'}</p>
          <div className="mc-actions">
            {!user && <Link className="btn" to="/account"><span>Sign in to view orders</span></Link>}
            <Link className="btn line" to="/"><span>Back to Mama Coco</span></Link>
          </div>
        </div>
      </div>
    )
  }

  const currentIdx = Math.max(0, STEPS.findIndex(([k]) => k === order.status))
  const isCancelled = order.status === 'cancelled'
  const isUnpaid = order.paymentMode === 'prepaid' && order.paymentStatus === 'pending'
  const helpLink = whatsappUrl(`Hello Mama Coco, I need help with my order #${order.orderNumber}.`)
  const backTo = isAdmin ? '/admin' : user ? '/account' : '/shop'
  const backLabel = isAdmin ? '← Back to Admin' : user ? '← Back to My Account' : '← Back to Shop'

  return (
    <div className="mc-page">
      <div className="mc-page-head no-print">
        <Link className="mc-link" to={backTo}>{backLabel}</Link>
        <div className="mc-actions">
          <button type="button" className="btn line" onClick={() => window.print()}><span>Print / Save Invoice</span></button>
          <a className="btn line" href={helpLink} target="_blank" rel="noreferrer"><span>Need help? WhatsApp</span></a>
        </div>
      </div>

      <div className="mc-card">
        <div className="mc-card-head">
          <div>
            <p className="fine">Mama Coco · Order Receipt</p>
            <h1>Order #{order.orderNumber}</h1>
            <p className="fine">
              Placed on {new Date(order.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
              {' · '}Parcel weight: {order.appliedWeightKg} kg
            </p>
          </div>
          <span className={`mc-pill mc-status-${order.status}`}>{order.status.replace(/_/g, ' ')}</span>
        </div>

        {isCancelled ? (
          <p className="mc-err">This order was cancelled.</p>
        ) : isUnpaid ? (
          <p className="mc-err">Payment was not completed, so this order is not confirmed. If money left your account, it will update here within a few minutes.</p>
        ) : (
          <ol className="mc-timeline" aria-label="Order progress">
            {STEPS.map(([key, label], idx) => (
              <li key={key} className={`mc-step ${idx <= currentIdx ? 'is-done' : ''} ${idx === currentIdx ? 'is-active' : ''}`}>
                <span className="mc-dot">{idx <= currentIdx ? '✓' : idx + 1}</span>
                <span>{label}</span>
              </li>
            ))}
          </ol>
        )}

        {notice && <p className="mc-ok no-print" role="status">{notice}</p>}
        {error && <p className="mc-err no-print" role="alert">{error}</p>}

        {canClaim && (
          <div className="mc-actions no-print">
            <button type="button" className="mc-mini mc-mini-dark" disabled={busy} onClick={claimOrder}>Save this order to my account</button>
          </div>
        )}

        {canAdmin && (
          <div className="mc-admin-bar no-print">
            <strong>Admin actions:</strong>
            {order.pickupStatus !== 'scheduled' && (
              <button type="button" className="mc-mini mc-mini-dark" disabled={busy} onClick={() => adminAction({ action: 'ready-to-pickup', id: order.id }, 'Shiprocket pickup scheduled & customer notified!')}>
                Ready to Pick Up (Notify Shiprocket)
              </button>
            )}
            {order.labelUrl && <a className="mc-mini" href={order.labelUrl} target="_blank" rel="noreferrer">Download Label PDF</a>}
            <button type="button" className="mc-mini" disabled={busy} onClick={() => adminAction({ action: 'resend-whatsapp', id: order.id }, 'Owner WhatsApp alert sent!')}>Send Owner WA Button</button>
            {order.status === 'delivered' && (
              <button type="button" className="mc-mini mc-mini-dark" disabled={busy} onClick={() => adminAction({ action: 'send-review-whatsapp', id: order.id })}>
                ★ Send Review Link (WA)
              </button>
            )}
            {order.status === 'delivered' && reviewWaUrl && (
              <a className="mc-mini" href={reviewWaUrl} target="_blank" rel="noreferrer">Open Customer WA Review Msg</a>
            )}
            <select aria-label="Update status" value={order.status} disabled={busy} onChange={(e) => adminAction({ action: 'update-order-status', id: order.id, status: e.target.value }, `Status updated to ${e.target.value.replace(/_/g, ' ')}.`)}>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="ready_to_pickup">Ready to Pick Up</option>
              <option value="shipped">Shipped</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        )}
      </div>

      <div className="mc-grid-2">
        <section className="mc-card">
          <h2>Snacks ordered ({order.items.reduce((s, i) => s + Number(i.qty || 1), 0)})</h2>
          <ul className="mc-detail-items">
            {order.items.map((it) => {
              const p = byId(it.sku)
              return (
                <li key={`${it.sku}-${it.weight}`} className="mc-detail-item">
                  <span className="cart-thumb" style={{ background: p?.ground || '#fff3dd' }}>
                    {p?.pack ? <Pack product={p} sizes="68px" alt="" /> : <span>MC</span>}
                  </span>
                  <div>
                    <strong>{it.name}</strong>
                    <div className="fine">{it.weight} · Qty {it.qty} · {rupees(it.price)} each</div>
                    {order.status === 'delivered' && p && (
                      <a className="mc-order-review-link no-print" href={`/snack/${encodeURIComponent(p.of || p.id)}/reviews`}>
                        ★ Write a review
                      </a>
                    )}
                  </div>
                  <strong>{rupees(Number(it.price || 0) * Number(it.qty || 1))}</strong>
                </li>
              )
            })}
          </ul>
          <div className="mc-summary">
            <div className="mc-sum-row"><span>Subtotal</span><b>{rupees(order.subtotal)}</b></div>
            <div className="mc-sum-row"><span>Delivery fee ({order.appliedWeightKg} kg slab)</span><b>{order.shippingFee === 0 ? 'Free' : rupees(order.shippingFee ?? 0)}</b></div>
            <p className="cart-total"><span>Grand total</span><b>{rupees(order.grandTotal ?? order.subtotal)}</b></p>
          </div>
        </section>

        <div className="mc-stack">
          <section className="mc-card">
            <h2>Courier &amp; live tracking</h2>
            <dl className="mc-facts">
              <div><dt>Courier partner</dt><dd><strong>{order.courierName || 'Shiprocket Courier'}</strong></dd></div>
              {order.estimatedEtd && <div><dt>Estimated arrival</dt><dd>{order.estimatedEtd}</dd></div>}
              {order.pickupScheduledDate && <div><dt>Pickup scheduled</dt><dd>{order.pickupScheduledDate}</dd></div>}
              {order.awbCode && <div><dt>AWB Tracking #</dt><dd><code>{order.awbCode}</code></dd></div>}
            </dl>
            {order.awbCode ? (
              <>
                <div className="mc-actions no-print">
                  <a className="btn" href={tracking?.trackUrl || `https://shiprocket.co/tracking/${encodeURIComponent(order.awbCode)}`} target="_blank" rel="noreferrer"><span>Track live on Shiprocket</span></a>
                </div>
                {tracking?.available && tracking.activities?.length > 0 && (
                  <ul className="mc-scans">
                    {tracking.activities.map((a, i) => (
                      <li key={`${a.date}-${i}`}>
                        <strong>{a.status || a.activity}</strong>
                        <div className="fine">{[a.location, a.date].filter(Boolean).join(' · ')}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="fine">Your AWB tracking number will appear here (and be sent to your Email &amp; WhatsApp) once Mama Coco schedules pickup.</p>
            )}
          </section>

          <section className="mc-card">
            <h2>Payment &amp; delivery</h2>
            <dl className="mc-facts">
              <div><dt>Payment mode</dt><dd><strong>{order.paymentMode === 'cod' ? 'Cash on Delivery (COD)' : 'Razorpay Online'}</strong></dd></div>
              <div>
                <dt>Payment status</dt>
                <dd><span className={`mc-pill ${order.paymentStatus === 'paid' || order.paymentStatus === 'cod_confirmed' ? 'mc-pill-ok' : ''}`}>{order.paymentStatus === 'paid' ? 'Paid' : order.paymentStatus === 'cod_confirmed' ? 'COD Confirmed' : order.paymentStatus}</span></dd>
              </div>
              {order.razorpayPaymentId && <div><dt>Razorpay Payment ID</dt><dd><code>{order.razorpayPaymentId}</code></dd></div>}
              <div><dt>Recipient</dt><dd><strong>{order.customerName}</strong></dd></div>
              {order.phone && <div><dt>Phone</dt><dd>+91 {String(order.phone).replace(/\D/g, '').slice(-10)}</dd></div>}
              {order.email && <div><dt>Email</dt><dd>{order.email}</dd></div>}
              <div><dt>Address</dt><dd>{[order.address, order.town, order.state || 'Kerala', `PIN ${order.pin}`].filter(Boolean).join(', ')}</dd></div>
              {order.giftTag && <div><dt>Gift hamper</dt><dd>{order.giftTag}</dd></div>}
              {order.note && <div><dt>Note</dt><dd>{order.note}</dd></div>}
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}
