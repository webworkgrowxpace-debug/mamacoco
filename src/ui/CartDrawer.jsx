import { useEffect, useMemo, useRef, useState } from 'react'
import { site } from '../data/site'
import { useAuth } from '../lib/auth'
import { useCart } from '../lib/cart'
import { useCatalog } from '../lib/catalogStore'
import { goTo } from '../lib/motion'
import { rupees } from '../lib/order'
import { rememberOrder } from '../lib/lastOrder'
import { loadRazorpay } from '../lib/razorpay'
import { Link, navigate } from '../lib/router'
import { calculateParcelMetrics, getSlabUpsellInfo, isValidPincode } from '../lib/shipping'
import { Sheet } from './Sheet'
import { Pack, Mama } from './Pack'
import { Stepper } from './Buy'
import { Icon } from './Icon'

const DETAILS_KEY = 'mamacoco_details'
const BLANK = { label: 'Home', name: '', phone: '', email: '', address: '', town: '', state: 'Kerala', pin: '', note: '' }

function loadDetails() {
  try {
    return { ...BLANK, ...JSON.parse(localStorage.getItem(DETAILS_KEY)) }
  } catch {
    return BLANK
  }
}

function cleanPhone(v) {
  let d = String(v || '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d
}

// Asks a few times: the payment is already made, so a weak signal must not look like a failed order.
async function confirmPayment(payload) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch('/api/checkout.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify-razorpay-payment', ...payload }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) return data.order
      if (res.status < 500) attempt = 4
    } catch { /* offline: try again */ }
    if (attempt >= 4) return null
    await new Promise((r) => setTimeout(r, attempt * 1500))
  }
}

const FIELDS = [
  ['name', 'Full name', { autoComplete: 'name' }, (v) => v.trim().length > 1 || 'Tell us who to pack it for.'],
  ['phone', 'Mobile number (10 digits)', { autoComplete: 'tel', inputMode: 'tel', maxLength: 13 }, (v) => /^[6-9]\d{9}$/.test(cleanPhone(v)) || 'Enter a valid 10-digit mobile number.'],
  ['email', 'Email for receipt (optional)', { type: 'email', autoComplete: 'email' }, (v) => !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) || 'Enter a valid email address.'],
  ['address', 'House / Street address', { autoComplete: 'street-address' }, (v) => v.trim().length >= 5 || 'Enter your house or street address.'],
  ['town', 'Town / City', { autoComplete: 'address-level2' }, (v) => v.trim().length > 1 || 'Add your town or city.'],
  ['state', 'State', { autoComplete: 'address-level1' }, (v) => v.trim().length > 1 || 'Enter your state.'],
  ['pin', 'PIN code', { autoComplete: 'postal-code', inputMode: 'numeric', maxLength: 6 }, (v) => isValidPincode(v) || 'Enter all 6 digits.'],
]

export function CartDrawer() {
  const { lines, total, gift, clearGift, clear, open, setOpen, setQty, add } = useCart()
  const { user, saveAddress } = useAuth()
  const { skus, shippingSettings, refreshCatalog } = useCatalog()

  const [details, setDetails] = useState(loadDetails)
  const [errors, setErrors] = useState({})
  const [paymentMode, setPaymentMode] = useState('prepaid')
  const [shippingState, setShippingState] = useState({ status: 'idle', data: null, error: null })
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutError, setCheckoutError] = useState(null)
  const [confirmedOrder, setConfirmedOrder] = useState(null)
  const [paidUnconfirmed, setPaidUnconfirmed] = useState(null)
  const requestRef = useRef({ key: '', id: '' })

  const savedAddresses = useMemo(() => (user && Array.isArray(user.addresses) ? user.addresses : []), [user])
  const [selectedAddrId, setSelectedAddrId] = useState(() => savedAddresses[0]?.id ?? null)
  const [addingNewAddr, setAddingNewAddr] = useState(false)
  const [saveNewToAccount, setSaveNewToAccount] = useState(true)

  useEffect(() => {
    if (savedAddresses.length === 0) {
      setSelectedAddrId(null)
      if (user) {
        setDetails((curr) => ({
          ...curr,
          name: curr.name || user.fullName || '',
          email: curr.email || user.email || '',
          phone: curr.phone || user.phone || '',
        }))
      }
      return
    }
    setSelectedAddrId((curr) => {
      if (curr && savedAddresses.some((a) => a.id === curr)) return curr
      const def = savedAddresses.find((a) => a.isDefault) || savedAddresses[0]
      return def.id
    })
  }, [savedAddresses, user])

  const useSavedAddress = Boolean(user && savedAddresses.length > 0 && !addingNewAddr)
  const activeSaved = useSavedAddress ? (savedAddresses.find((a) => a.id === selectedAddrId) || savedAddresses[0]) : null
  const activeDetails = activeSaved
    ? {
        name: activeSaved.fullName,
        phone: activeSaved.phone,
        email: user?.email || details.email || '',
        address: activeSaved.address,
        town: activeSaved.town,
        state: activeSaved.state || 'Kerala',
        pin: activeSaved.pin,
        note: details.note,
      }
    : details

  const codAvailable = Boolean(shippingSettings.codEnabled)
  const effectiveMode = codAvailable && paymentMode === 'cod' ? 'cod' : 'prepaid'
  const itemsKey = useMemo(() => lines.map((l) => `${l.product.id}:${l.qty}`).join(','), [lines])
  const activePin = String(activeDetails.pin || '').trim()

  const localMetrics = useMemo(
    () => calculateParcelMetrics(lines.map((l) => ({ qty: l.qty, shipping: l.product.shipping })), { tareGrams: shippingSettings.packagingTareGrams }),
    [lines, shippingSettings.packagingTareGrams],
  )
  const slabUpsell = useMemo(
    () => getSlabUpsellInfo(lines, skus, { tareGrams: shippingSettings.packagingTareGrams, limit: 4 }),
    [lines, skus, shippingSettings.packagingTareGrams],
  )

  useEffect(() => {
    if (!open || !isValidPincode(activePin) || lines.length === 0) {
      setShippingState({ status: 'idle', data: null, error: null })
      return undefined
    }
    setShippingState({ status: 'loading', data: null, error: null })
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/shipping-rate.php', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deliveryPostcode: activePin,
            items: lines.map((l) => ({ sku: l.product.id, qty: l.qty })),
            cod: effectiveMode === 'cod',
          }),
          signal: controller.signal,
        })
        const data = await res.json().catch(() => ({}))
        if (controller.signal.aborted) return
        if (data.serviceable === true) setShippingState({ status: 'ready', data, error: null })
        else if (data.serviceable === false) setShippingState({ status: 'unserviceable', data, error: data.message || `Courier delivery is not available to PIN ${activePin}.` })
        else setShippingState({ status: 'fallback', data, error: data.message || data.error || 'Standard courier applies.' })
      } catch (err) {
        if (err.name === 'AbortError') return
        setShippingState({ status: 'fallback', data: null, error: 'Live courier lookup unavailable right now.' })
      }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [open, activePin, itemsKey, effectiveMode, lines])

  const close = () => {
    setOpen(false)
    if (confirmedOrder) setConfirmedOrder(null)
  }

  const change = (field, value) => {
    const cleanVal = field === 'pin' ? value.replace(/\D/g, '').slice(0, 6) : value
    const next = { ...details, [field]: cleanVal }
    setDetails(next)
    setErrors((c) => ({ ...c, [field]: undefined }))
    setCheckoutError(null)
    try { localStorage.setItem(DETAILS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }

  const activeShipping = shippingState.status === 'ready' ? shippingState.data : null
  const shippingFee = activeShipping ? activeShipping.rate : 0
  const unpricedCount = lines.filter((l) => !l.product.price).length
  const outOfStockLines = lines.filter((l) => l.product.inStock === false)
  const outOfStockCount = outOfStockLines.length
  const grandTotal = unpricedCount === 0 ? total + shippingFee : null

  const removeOutOfStock = () => {
    for (const l of outOfStockLines) setQty(l.product.id, 0)
  }

  const finishOrder = (order) => {
    try { localStorage.setItem(DETAILS_KEY, JSON.stringify({ ...details, note: '' })) } catch { /* ignore */ }
    clear()
    rememberOrder(order)
    requestRef.current = { key: '', id: '' }
    setPaidUnconfirmed(null)
    setCheckoutError(null)
    setConfirmedOrder(order)
  }

  const submit = async (e) => {
    e.preventDefault()
    setCheckoutError(null)
    if (outOfStockCount > 0) { setCheckoutError('Remove out-of-stock items to continue checkout.'); return }
    if (unpricedCount > 0) { setCheckoutError('Remove unpriced items to pay online.'); return }
    if (shippingState.status === 'unserviceable') { setCheckoutError(shippingState.error || 'PIN not serviceable.'); return }

    if (!useSavedAddress) {
      const found = {}
      for (const [f, , , check] of FIELDS) {
        const res = check(details[f])
        if (res !== true) found[f] = res
      }
      setErrors(found)
      const first = Object.keys(found)[0]
      if (first) { e.currentTarget.elements[first]?.focus(); return }
    }

    const giftSummary = gift ? [gift.to && `For ${gift.to}`, gift.message].filter(Boolean).join(': ') : ''
    const payload = {
      name: activeDetails.name,
      phone: cleanPhone(activeDetails.phone),
      email: activeDetails.email || '',
      address: activeDetails.address,
      town: activeDetails.town,
      state: activeDetails.state || 'Kerala',
      pin: activePin,
      gift: giftSummary,
      note: details.note || '',
      items: lines.map((l) => ({ sku: l.product.id, qty: l.qty })),
      ...(grandTotal !== null && shippingState.status === 'ready' ? { expectedTotal: grandTotal } : {}),
    }
    // The same snackBox sent twice (double tap, retry) must stay one order.
    const key = JSON.stringify([effectiveMode, payload])
    if (requestRef.current.key !== key) requestRef.current = { key, id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('') }
    payload.requestId = requestRef.current.id
    const refuse = (data, fallback) => {
      if (data.cartChanged) refreshCatalog()
      return new Error(data.error || fallback)
    }

    setCheckoutBusy(true)
    try {
      if (user && !useSavedAddress && saveNewToAccount) {
        try {
          await saveAddress({
            label: details.label || 'Home',
            fullName: payload.name,
            phone: payload.phone,
            address: payload.address,
            town: payload.town,
            state: payload.state,
            pin: payload.pin,
            isDefault: savedAddresses.length === 0,
          })
          setAddingNewAddr(false)
        } catch { /* non-blocking */ }
      }

      if (effectiveMode === 'cod') {
        const res = await fetch('/api/checkout.php', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'place-cod-order', ...payload }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.ok) throw refuse(data, 'Could not confirm your COD order.')
        finishOrder(data.order)
        return
      }

      const res = await fetch('/api/checkout.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create-razorpay-order', ...payload }),
      })
      const orderData = await res.json().catch(() => ({}))
      if (res.ok && orderData.alreadyPaid) { finishOrder(orderData.order); return }
      if (!res.ok || !orderData.razorpayOrderId) throw refuse(orderData, 'Could not start Razorpay checkout.')

      const Razorpay = await loadRazorpay()
      await new Promise((resolve, reject) => {
        const rzp = new Razorpay({
          key: orderData.keyId,
          amount: orderData.amountPaise,
          currency: orderData.currency || 'INR',
          name: 'Mama Coco',
          description: `Order ${orderData.orderNumber}`,
          order_id: orderData.razorpayOrderId,
          prefill: { name: payload.name.trim(), email: payload.email.trim() || undefined, contact: payload.phone },
          notes: { order_number: orderData.orderNumber, pin: payload.pin },
          theme: { color: '#5a2a16' },
          modal: { ondismiss: () => { setCheckoutError('Payment was not completed. Your snackBox is saved, so you can try again.'); resolve('dismissed') } },
          handler: async (response) => {
            const order = await confirmPayment({
              orderNumber: orderData.orderNumber,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            })
            if (order) finishOrder(order)
            else setPaidUnconfirmed({ orderNumber: orderData.orderNumber, paymentId: response.razorpay_payment_id })
            resolve('paid')
          },
        })
        rzp.on('payment.failed', (resp) => reject(new Error(resp?.error?.description || 'Payment failed.')))
        rzp.open()
      })
    } catch (err) {
      setCheckoutError(err.message || 'Checkout could not be completed.')
    } finally {
      setCheckoutBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={close} className="cart" label={`Your ${site.box}`}>
      <div className="cart-head">
        <h2>{confirmedOrder ? 'Order confirmed' : `Your ${site.box}`}</h2>
        <button type="button" className="round" onClick={close} aria-label={`Close your ${site.box}`}><Icon name="close" /></button>
      </div>

      {confirmedOrder ? (
        <div className="cart-body">
          <div className="mc-confirmed">
            <span className="mc-pill mc-pill-ok">
              {confirmedOrder.paymentMode === 'cod' ? 'Cash on Delivery Confirmed' : 'Payment Verified · Razorpay'}
            </span>
            <p className="mc-confirmed-num">Order <strong>#{confirmedOrder.orderNumber}</strong></p>
            <p className="fine">Thank you, {confirmedOrder.customerName}! Mama Coco will pack your snackBox fresh for courier pickup.</p>
            <dl className="mc-facts">
              <div><dt>Total</dt><dd><strong>{rupees(confirmedOrder.grandTotal)}</strong></dd></div>
              {confirmedOrder.razorpayPaymentId && <div><dt>Payment ID</dt><dd><code>{confirmedOrder.razorpayPaymentId}</code></dd></div>}
              {confirmedOrder.courierName && <div><dt>Courier</dt><dd>{confirmedOrder.courierName}{confirmedOrder.estimatedEtd ? ` · Est. ${confirmedOrder.estimatedEtd}` : ''}</dd></div>}
              <div><dt>Deliver to</dt><dd>{confirmedOrder.address}, {confirmedOrder.town} — PIN {confirmedOrder.pin}</dd></div>
            </dl>
            <div className="mc-actions">
              <Link
                className="btn wide"
                to={`/order/${encodeURIComponent(confirmedOrder.orderNumber)}${confirmedOrder.receiptToken ? `?token=${encodeURIComponent(confirmedOrder.receiptToken)}` : ''}`}
                onClick={close}
              >
                <span>View order details</span><Icon name="right" size={16} />
              </Link>
              {user && <Link className="btn line wide" to="/account" onClick={close}><span>My orders</span></Link>}
            </div>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <div className="cart-empty">
          <p>Nothing in here yet.</p>
          <p className="hand">She’s looking at you.</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              close()
              if (window.location.pathname === '/' || window.location.pathname === '') {
                setTimeout(() => goTo('#pantry'), 60)
              } else if (window.location.pathname !== '/shop') {
                navigate('/shop')
              }
            }}
          >
            <span>Raid the pantry</span><Icon name="right" size={16} />
          </button>
          <Mama small />
        </div>
      ) : (
        <div className="cart-body">
          {outOfStockCount > 0 && (
            <div className="mc-err cart-oos-banner" role="alert">
              <span>{outOfStockCount === 1 ? '1 snack in your snackBox is now out of stock.' : `${outOfStockCount} snacks in your snackBox are now out of stock.`}</span>
              <button type="button" className="mc-mini" onClick={removeOutOfStock}>Remove</button>
            </div>
          )}

          <ul className="cart-lines">
            {lines.map(({ product, qty }) => {
              const isOos = product.inStock === false
              return (
                <li key={product.id} className={isOos ? 'cart-line-oos' : ''}>
                  <span className="cart-thumb" style={{ background: product.ground }}><Pack product={product} sizes="90px" alt="" /></span>
                  <div>
                    <div className="cart-line-title">
                      <h3>{product.name}</h3>
                      {isOos && <span className="mc-pill mc-pill-oos">Out of stock</span>}
                    </div>
                    <p>{product.weight}, {product.price != null ? `${rupees(product.price)} each` : 'Price on WhatsApp'}{product.egg && ', has eggs'}</p>
                    <div className="cart-controls">
                      {isOos ? (
                        <button type="button" className="mc-mini" onClick={() => setQty(product.id, 0)}>Remove from {site.box}</button>
                      ) : (
                        <>
                          <Stepper name={product.name} qty={qty} onChange={(n) => setQty(product.id, n)} />
                          <button type="button" className="bin" onClick={() => setQty(product.id, 0)} aria-label={`Remove ${product.name}`}><Icon name="bin" size={18} /></button>
                        </>
                      )}
                    </div>
                  </div>
                  <b>{product.price != null ? rupees(product.price * qty) : '—'}</b>
                </li>
              )
            })}
          </ul>

          {gift && (
            <div className="cart-gift">
              <p className="hand">{gift.to ? `For ${gift.to}` : 'A gift'}{gift.message ? `: “${gift.message}”` : ''}</p>
              <button type="button" onClick={clearGift}>Not a gift</button>
            </div>
          )}

          <div className="mc-summary">
            <div className="mc-sum-row"><span>Subtotal</span><b>{rupees(total)}</b></div>
            <div className="mc-sum-row">
              <span>Delivery fee <small>({localMetrics.appliedWeightKg} kg slab)</small></span>
              <b>
                {shippingState.status === 'loading'
                  ? 'Checking…'
                  : activeShipping
                    ? activeShipping.rate === 0 ? 'Free' : rupees(activeShipping.rate)
                    : isValidPincode(activePin) ? 'Standard' : 'Enter PIN'}
              </b>
            </div>
            {activeShipping && (
              <p className="mc-ship-ok" role="status">
                {activeShipping.courierName}{activeShipping.etd ? ` · Est. ${activeShipping.etd}` : ''}
                {activeShipping.freeShippingApplied ? ' · Free shipping unlocked!' : ''}
              </p>
            )}
            {shippingState.status === 'unserviceable' && <p className="mc-err" role="alert">{shippingState.error}</p>}
            {shippingState.status === 'fallback' && <p className="fine">{shippingState.error}</p>}
            <p className="cart-total"><span>Total payable</span><b>{grandTotal !== null ? rupees(grandTotal) : '—'}</b></p>
          </div>

          {activeShipping?.freeShippingApplied ? (
            <div className="mc-upsell" role="status">
              <strong>Free delivery unlocked!</strong>
              <p className="fine">Add any extra snacks with ₹0 delivery fee.</p>
            </div>
          ) : slabUpsell.remainingGrams > 0 && slabUpsell.suggestions.length > 0 ? (
            <div className="mc-upsell" aria-label="Add more snacks at the same shipping charge">
              <div className="mc-upsell-head">
                <strong>
                  {activeShipping
                    ? `Same ${rupees(activeShipping.rate)} shipping — add up to ${slabUpsell.remainingGrams} g more for ₹0 extra delivery!`
                    : `Add up to ${slabUpsell.remainingGrams} g more in this ${slabUpsell.appliedWeightKg} kg shipping slab!`}
                </strong>
                <span>{slabUpsell.usedGrams} g / {slabUpsell.slabGrams} g used</span>
              </div>
              <div className="mc-slab-bar" aria-hidden="true"><span style={{ width: `${slabUpsell.fillPercent}%` }} /></div>
              <ul className="mc-upsell-list">
                {slabUpsell.suggestions.map(({ product, weightGrams }) => (
                  <li key={product.id} className="mc-upsell-item">
                    <span className="mc-upsell-pic" style={{ background: product.ground }}><Pack product={product} sizes="52px" alt="" /></span>
                    <div className="mc-upsell-info">
                      <strong>{product.name}</strong>
                      <span>{product.weight} · {rupees(product.price)} · {weightGrams} g</span>
                    </div>
                    <button type="button" className="mc-mini mc-mini-dark" onClick={() => add(product.id)}>+ Add</button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mc-upsell" role="status">
              <strong>Great value snackBox!</strong>
              <p className="fine">Your {slabUpsell.appliedWeightKg} kg slab is packed efficiently ({slabUpsell.usedGrams} g / {slabUpsell.slabGrams} g).</p>
            </div>
          )}

          <form className="cart-form" onSubmit={submit} noValidate>
            <div className="mc-form-head">
              <h3>{useSavedAddress ? 'Select delivery address' : 'Where should it go?'}</h3>
              {user && <Link className="mc-link" to="/account" onClick={close}>Manage addresses</Link>}
            </div>

            {useSavedAddress ? (
              <div className="mc-addr-picker" role="radiogroup" aria-label="Saved delivery addresses">
                {savedAddresses.map((addr) => {
                  const selected = activeSaved?.id === addr.id
                  return (
                    <button
                      key={addr.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`mc-addr-opt ${selected ? 'is-selected' : ''}`}
                      onClick={() => { setSelectedAddrId(addr.id); setCheckoutError(null) }}
                    >
                      <div className="mc-addr-opt-top">
                        <span className="mc-radio" aria-hidden="true" />
                        <strong>{addr.label || 'Home'}</strong>
                        {addr.isDefault && <span className="mc-pill mc-pill-ok">Default</span>}
                      </div>
                      <p>{addr.fullName} · +91 {String(addr.phone || '').replace(/\D/g, '').slice(-10)}</p>
                      <p className="fine">{addr.address}, {addr.town}, {addr.state || 'Kerala'} — PIN {addr.pin}</p>
                    </button>
                  )
                })}
                <button type="button" className="mc-mini" onClick={() => setAddingNewAddr(true)}>+ Deliver to a different address</button>
              </div>
            ) : (
              <>
                {user && savedAddresses.length > 0 && (
                  <button type="button" className="mc-mini" onClick={() => setAddingNewAddr(false)}>← Choose from saved addresses</button>
                )}
                {FIELDS.map(([f, label, props]) => (
                  <label key={f}>
                    {label}
                    <input
                      name={f}
                      value={details[f]}
                      onChange={(ev) => change(f, ev.target.value)}
                      aria-invalid={Boolean(errors[f])}
                      {...props}
                    />
                    {errors[f] && <em>{errors[f]}</em>}
                  </label>
                ))}
                {user && (
                  <label className="mc-check">
                    <input type="checkbox" checked={saveNewToAccount} onChange={(ev) => setSaveNewToAccount(ev.target.checked)} />
                    <span>Save this address to my account for next time</span>
                  </label>
                )}
              </>
            )}

            <div className="mc-chips" role="group" aria-label="Payment method">
              <button type="button" className="mc-chip" aria-pressed={effectiveMode === 'prepaid'} onClick={() => { setPaymentMode('prepaid'); setCheckoutError(null) }}>Pay Online (Razorpay)</button>
              {codAvailable && (
                <button type="button" className="mc-chip" aria-pressed={effectiveMode === 'cod'} onClick={() => { setPaymentMode('cod'); setCheckoutError(null) }}>Cash on Delivery</button>
              )}
            </div>

            {paidUnconfirmed && (
              <p className="mc-err" role="alert">
                Your payment went through (ID {paidUnconfirmed.paymentId}), but we could not reach the shop to confirm order #{paidUnconfirmed.orderNumber}. Please do not pay again. Message us on WhatsApp with this order number.
              </p>
            )}
            {checkoutError && <p className="mc-err" role="alert">{checkoutError}</p>}

            <button
              type="submit"
              className="btn wide"
              disabled={checkoutBusy || Boolean(paidUnconfirmed) || shippingState.status === 'loading' || unpricedCount > 0 || outOfStockCount > 0 || shippingState.status === 'unserviceable'}
            >
              <span>
                {checkoutBusy
                  ? (effectiveMode === 'cod' ? 'Confirming order…' : 'Opening Razorpay…')
                  : shippingState.status === 'loading'
                    ? 'Calculating delivery fee…'
                    : effectiveMode === 'cod'
                      ? `Confirm COD Order${grandTotal !== null ? ` · ${rupees(grandTotal)}` : ''}`
                      : `Pay ${grandTotal !== null ? rupees(grandTotal) : ''} with Razorpay`}
              </span>
              <Icon name="right" size={18} />
            </button>
            <p className="fine">
              {effectiveMode === 'cod'
                ? 'Pay in cash or UPI when your courier delivers the snackBox.'
                : 'Secured by Razorpay · UPI, Credit/Debit Cards, Netbanking & Wallets.'}
            </p>
          </form>
        </div>
      )}
    </Sheet>
  )
}
