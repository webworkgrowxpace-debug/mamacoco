import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { categories } from '../data/products'
import { useAuth } from '../lib/auth'
import { useCatalog } from '../lib/catalogStore'
import { rupees } from '../lib/order'
import { Link } from '../lib/router'
import { isValidPincode } from '../lib/shipping'

async function adminPost(payload) {
  const res = await fetch('/api/admin', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Admin request failed')
  return data
}

export function AdminPage() {
  const { user, isAdmin, loading: authLoading } = useAuth()
  const { refreshCatalog } = useCatalog()
  const [tab, setTab] = useState('products')
  const [data, setData] = useState({ skus: [], orders: [], shippingSettings: null, integrations: null })
  const [loading, setLoading] = useState(true)
  const [catFilter, setCatFilter] = useState('all')
  const [stockFilter, setStockFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [stockBusyId, setStockBusyId] = useState(null)
  const [orderFilter, setOrderFilter] = useState('all')
  const [orderSearch, setOrderSearch] = useState('')
  const orderQueryRef = useRef('')
  const [drafts, setDrafts] = useState({})
  const [editingSku, setEditingSku] = useState(null)
  const [askDelete, setAskDelete] = useState(false)
  const [settingsForm, setSettingsForm] = useState({ pickupPincode: '683550', packagingTareGrams: 60, freeShippingThreshold: 0, courierMode: 'cheapest', codEnabled: true })
  const [testSku, setTestSku] = useState('')
  const [testQty, setTestQty] = useState(1)
  const [testPin, setTestPin] = useState('682001')
  const [testResult, setTestResult] = useState(null)
  const [notice, setNotice] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const flash = (msg, ms = 4500) => {
    setNotice(msg)
    setError(null)
    setTimeout(() => setNotice((c) => (c === msg ? null : c)), ms)
  }

  const loadAdmin = useCallback(async () => {
    if (!isAdmin) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/admin', { credentials: 'same-origin' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not load admin dashboard.')
      setData(json)
      if (json.shippingSettings) setSettingsForm(json.shippingSettings)
      const nextDrafts = {}
      for (const s of json.skus || []) {
        nextDrafts[s.id] = {
          id: s.id,
          weight: s.weight,
          price: s.price ?? '',
          weightGrams: s.shipping?.weightGrams ?? 180,
          length: s.shipping?.length ?? 14,
          breadth: s.shipping?.breadth ?? 10,
          height: s.shipping?.height ?? 6,
          inStock: s.inStock !== false,
          isActive: s.isActive !== false,
        }
      }
      setDrafts(nextDrafts)
      if (!testSku && json.skus?.[0]?.id) setTestSku(json.skus[0].id)
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }, [isAdmin, testSku])

  useEffect(() => { if (isAdmin) loadAdmin() }, [isAdmin, loadAdmin])

  // The server filters and pages orders, so every order can be found however many there are.
  const loadOrders = useCallback(async ({ before = 0 } = {}) => {
    const query = new URLSearchParams({ view: 'orders', status: orderFilter, q: orderSearch.trim() }).toString()
    orderQueryRef.current = query
    try {
      const res = await fetch(`/api/admin?${query}${before ? `&before=${before}` : ''}`, { credentials: 'same-origin' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not load orders.')
      if (orderQueryRef.current !== query) return // an older search answered late
      setData((c) => ({ ...c, ...json, orders: before ? [...c.orders, ...json.orders.filter((o) => !c.orders.some((x) => x.id === o.id))] : json.orders }))
    } catch (err) { setError(err.message) }
  }, [orderFilter, orderSearch])

  useEffect(() => {
    if (!isAdmin || tab !== 'orders') return undefined
    const t = setTimeout(() => loadOrders(), 250)
    return () => clearTimeout(t)
  }, [isAdmin, tab, loadOrders])

  const inStockCount = useMemo(() => (data.skus || []).filter((s) => s.inStock !== false).length, [data.skus])
  const outOfStockCount = (data.skus || []).length - inStockCount

  const filteredSkus = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (data.skus || []).filter((s) => {
      if (catFilter !== 'all' && s.category !== catFilter) return false
      const isIn = (drafts[s.id]?.inStock ?? s.inStock) !== false
      if (stockFilter === 'in' && !isIn) return false
      if (stockFilter === 'out' && isIn) return false
      if (!q) return true
      return s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)
    })
  }, [data.skus, drafts, catFilter, stockFilter, query])

  if (authLoading) return <div className="mc-page"><p className="fine">Checking access…</p></div>
  if (!user || !isAdmin) {
    return (
      <div className="mc-page mc-page-narrow">
        <div className="mc-card">
          <h1>Admin access required</h1>
          <p className="fine">Sign in with your Mama Coco admin account (WhatsApp OTP <code>7558888422</code> or email <code>admin@mamacoco.in</code>).</p>
          <div className="mc-actions">
            <Link className="btn" to="/account"><span>Sign in</span></Link>
            <Link className="btn line" to="/"><span>Back to shop</span></Link>
          </div>
        </div>
      </div>
    )
  }

  const updateDraft = (id, key, val) => setDrafts((curr) => ({ ...curr, [id]: { ...curr[id], [key]: val } }))

  const toggleStockNow = async (sku) => {
    const currentInStock = (drafts[sku.id]?.inStock ?? sku.inStock) !== false
    const nextInStock = !currentInStock
    setStockBusyId(sku.id)
    setError(null)
    updateDraft(sku.id, 'inStock', nextInStock)
    setData((c) => ({ ...c, skus: c.skus.map((x) => (x.id === sku.id ? { ...x, inStock: nextInStock } : x)) }))
    try {
      await adminPost({ action: 'toggle-stock', id: sku.id, inStock: nextInStock })
      await refreshCatalog()
      flash(`${sku.name} (${sku.weight}) marked ${nextInStock ? 'In stock' : 'Out of stock'}!`)
    } catch (err) {
      updateDraft(sku.id, 'inStock', currentInStock)
      setData((c) => ({ ...c, skus: c.skus.map((x) => (x.id === sku.id ? { ...x, inStock: currentInStock } : x)) }))
      setError(err.message)
    } finally {
      setStockBusyId(null)
    }
  }

  const saveBulk = async () => {
    setSaving(true); setError(null)
    try {
      const res = await adminPost({ action: 'save-skus-bulk', skus: Object.values(drafts) })
      await refreshCatalog()
      await loadAdmin()
      flash(`Saved ${res.updated} snack variants (prices, weights & box dimensions updated live!).`)
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const saveSingleSku = async (e) => {
    e.preventDefault()
    setSaving(true); setError(null)
    try {
      await adminPost({ action: 'save-sku', sku: editingSku })
      setEditingSku(null)
      await refreshCatalog()
      await loadAdmin()
      flash('Snack details updated!')
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const openEditor = (sku) => { setAskDelete(false); setEditingSku(sku && structuredClone(sku)) }

  // The first size stands for the snack itself, so deleting it takes the other sizes along.
  const otherSizes = editingSku ? data.skus.filter((s) => s.of === editingSku.id) : []
  const deleteName = editingSku && (editingSku.of ? `the ${editingSku.weight} size of ${editingSku.name}` : otherSizes.length ? `${editingSku.name} with all its sizes (${[editingSku, ...otherSizes].map((s) => s.weight).join(', ')})` : editingSku.name)

  const deleteSku = async () => {
    setSaving(true); setError(null)
    try {
      await adminPost({ action: 'delete-sku', id: editingSku.id })
      openEditor(null)
      await refreshCatalog()
      await loadAdmin()
      flash(`Deleted ${deleteName}.`)
    } catch (err) { setAskDelete(false); setError(err.message) }
    finally { setSaving(false) }
  }

  const triggerReadyToPickup = async (order) => {
    setSaving(true); setError(null)
    try {
      const res = await adminPost({ action: 'ready-to-pickup', id: order.id })
      await loadOrders()
      flash(`Shiprocket pickup scheduled for #${order.orderNumber}! AWB: ${res.awbCode}`)
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const resendWhatsApp = async (order) => {
    setSaving(true); setError(null)
    try {
      await adminPost({ action: 'resend-whatsapp', id: order.id })
      await loadOrders()
      flash(`WhatsApp "Ready to Pick Up" alert sent for #${order.orderNumber}!`)
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const updateOrderStatus = async (id, status) => {
    try {
      const res = await adminPost({ action: 'update-order-status', id, status })
      setData((c) => ({ ...c, orders: c.orders.map((o) => (o.id === id ? { ...o, status, paymentStatus: res.paymentStatus || o.paymentStatus } : o)) }))
      if (res.warning) {
        flash(res.warning, 20000)
      } else if (status === 'delivered') {
        if (res.reviewWhatsapp?.ok) {
          flash('Order marked delivered · Review link automatically sent to customer on WhatsApp!')
        } else if (res.reviewWaUrl) {
          flash('Order marked delivered · Tap "★ Send Review WA" to send the pre-filled WhatsApp review link.')
        } else {
          flash('Order status updated to delivered.')
        }
      } else {
        flash(`Order status updated to ${status.replace(/_/g, ' ')}.`)
      }
    } catch (err) { setError(err.message) }
  }

  const sendReviewWhatsApp = async (order) => {
    setSaving(true); setError(null)
    try {
      const res = await adminPost({ action: 'send-review-whatsapp', id: order.id })
      if (res.sent) {
        flash(`WhatsApp review link sent to ${order.customerName} for #${order.orderNumber}!`)
      } else if (res.reviewWaUrl) {
        window.open(res.reviewWaUrl, '_blank', 'noopener,noreferrer')
        flash(`Opened WhatsApp chat with review links for #${order.orderNumber}.`)
      } else {
        setError(res.error || 'No valid customer WhatsApp number on this order.')
      }
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const saveShippingSettings = async (e) => {
    e.preventDefault()
    setSaving(true); setError(null)
    try {
      await adminPost({ action: 'save-shipping-settings', settings: settingsForm })
      await refreshCatalog()
      flash('Shipping settings saved!')
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const runRateTest = async (e) => {
    e.preventDefault()
    if (!isValidPincode(testPin)) { setTestResult({ error: 'Enter a valid 6-digit PIN.' }); return }
    setTestResult({ loading: true })
    try {
      const res = await fetch('/api/shipping-rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deliveryPostcode: testPin, items: [{ sku: testSku, qty: Number(testQty) || 1 }], cod: false }),
      })
      setTestResult(await res.json())
    } catch (err) { setTestResult({ error: err.message }) }
  }

  const stats = data.orderStats || { total: 0, toPack: 0, pickups: 0, revenue: 0 }
  const visibleOrders = data.orders || []

  return (
    <div className="mc-page">
      <div className="mc-page-head">
        <div>
          <h1>Mama Coco Admin</h1>
          <p className="fine">Edit snack prices, gross weights (g), box dimensions (cm), orders, Shiprocket pickup, and settings.</p>
        </div>
        <div className="mc-actions">
          <Link className="btn line" to="/shop"><span>View live shop</span></Link>
          <Link className="btn line" to="/account"><span>My account</span></Link>
        </div>
      </div>

      <div className="mc-chips" role="tablist">
        <button type="button" className="mc-chip" aria-pressed={tab === 'products'} onClick={() => setTab('products')}>Snacks &amp; Weights ({data.skus.length})</button>
        <button type="button" className="mc-chip" aria-pressed={tab === 'orders'} onClick={() => setTab('orders')}>Orders ({stats.total})</button>
        <button type="button" className="mc-chip" aria-pressed={tab === 'shipping'} onClick={() => setTab('shipping')}>Shipping &amp; Integrations</button>
      </div>

      {notice && <p className="mc-ok" role="status">{notice}</p>}
      {error && <p className="mc-err" role="alert">{error}</p>}

      {loading ? (
        <p className="fine">Loading dashboard…</p>
      ) : tab === 'products' ? (
        <section className="mc-stack">
          {editingSku && (
            <form className="mc-card mc-form" onSubmit={saveSingleSku}>
              <div className="mc-card-head">
                <h2>Edit: {editingSku.name} ({editingSku.weight})</h2>
                <button type="button" className="mc-mini" onClick={() => openEditor(null)}>Close</button>
              </div>
              <div className="mc-row-2">
                <label>Snack name<input required value={editingSku.name} onChange={(e) => setEditingSku({ ...editingSku, name: e.target.value })} /></label>
                <label>Pack label<input required value={editingSku.weight} onChange={(e) => setEditingSku({ ...editingSku, weight: e.target.value })} /></label>
              </div>
              <div className="mc-row-2">
                <label>Price (₹, blank = ask)<input type="number" min="0" value={editingSku.price ?? ''} onChange={(e) => setEditingSku({ ...editingSku, price: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>Gross weight (g)<input type="number" min="1" value={editingSku.shipping?.weightGrams ?? 180} onChange={(e) => setEditingSku({ ...editingSku, shipping: { ...editingSku.shipping, weightGrams: Number(e.target.value) } })} /></label>
              </div>
              <label>Description line<input value={editingSku.line || ''} onChange={(e) => setEditingSku({ ...editingSku, line: e.target.value })} /></label>
              <label>Ingredients<textarea rows={2} value={editingSku.made || ''} onChange={(e) => setEditingSku({ ...editingSku, made: e.target.value })} /></label>
              <label className="mc-check">
                <input type="checkbox" checked={editingSku.inStock !== false} onChange={(e) => setEditingSku({ ...editingSku, inStock: e.target.checked })} />
                <span>In stock (available to order on the storefront)</span>
              </label>
              <button type="submit" className="btn" disabled={saving}><span>{saving ? 'Saving…' : 'Save snack details'}</span></button>
              <div className="mc-delete">
                {askDelete ? (
                  <div role="alertdialog" aria-label="Confirm delete">
                    <p><strong>Delete {deleteName}?</strong> This cannot be undone. Orders already placed stay as they are.</p>
                    <div className="mc-actions">
                      <button type="button" className="btn" disabled={saving} onClick={deleteSku}><span>{saving ? 'Deleting…' : 'Yes, delete'}</span></button>
                      <button type="button" className="btn line" autoFocus disabled={saving} onClick={() => setAskDelete(false)}><span>Keep it</span></button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="fine">To stop selling it for a while, untick “In stock” and save.</p>
                    <button type="button" className="mc-mini" disabled={saving} onClick={() => setAskDelete(true)}>Delete {editingSku.of ? `this ${editingSku.weight} size` : otherSizes.length ? 'this snack and all its sizes' : 'this snack'}</button>
                  </>
                )}
              </div>
            </form>
          )}

          <div className="mc-toolbar">
            <div className="mc-chips">
              <button type="button" className="mc-chip" aria-pressed={catFilter === 'all'} onClick={() => setCatFilter('all')}>All</button>
              {categories.map((c) => (
                <button key={c.id} type="button" className="mc-chip" aria-pressed={catFilter === c.id} onClick={() => setCatFilter(c.id)}>{c.label}</button>
              ))}
            </div>
            <div className="mc-actions">
              <div className="mc-chips" role="group" aria-label="Filter by stock">
                <button type="button" className="mc-chip" aria-pressed={stockFilter === 'all'} onClick={() => setStockFilter('all')}>All stock</button>
                <button type="button" className="mc-chip" aria-pressed={stockFilter === 'in'} onClick={() => setStockFilter('in')}>In stock ({inStockCount})</button>
                <button type="button" className="mc-chip" aria-pressed={stockFilter === 'out'} onClick={() => setStockFilter('out')}>Out of stock ({outOfStockCount})</button>
              </div>
              <input className="mc-search" type="search" placeholder="Search snacks…" value={query} onChange={(e) => setQuery(e.target.value)} />
              <button type="button" className="btn" disabled={saving} onClick={saveBulk}><span>{saving ? 'Saving…' : 'Save all weights & prices'}</span></button>
            </div>
          </div>

          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Snack</th>
                  <th>Pack</th>
                  <th>Price (₹)</th>
                  <th>Gross (g)</th>
                  <th>L (cm)</th>
                  <th>B (cm)</th>
                  <th>H (cm)</th>
                  <th>Stock status</th>
                  <th>Edit</th>
                </tr>
              </thead>
              <tbody>
                {filteredSkus.map((s) => {
                  const d = drafts[s.id] || {}
                  const isInStock = (d.inStock ?? s.inStock) !== false
                  return (
                    <tr key={s.id} className={isInStock ? '' : 'mc-row-oos'}>
                      <td><strong>{s.name}</strong><div className="fine">{s.id}</div></td>
                      <td><input className="mc-cell mc-cell-sm" value={d.weight ?? ''} onChange={(e) => updateDraft(s.id, 'weight', e.target.value)} /></td>
                      <td><input className="mc-cell mc-cell-num" type="number" min="0" placeholder="—" value={d.price ?? ''} onChange={(e) => updateDraft(s.id, 'price', e.target.value)} /></td>
                      <td><input className="mc-cell mc-cell-num" type="number" min="1" value={d.weightGrams ?? ''} onChange={(e) => updateDraft(s.id, 'weightGrams', e.target.value)} /></td>
                      <td><input className="mc-cell mc-cell-xs" type="number" step="0.5" min="0.5" value={d.length ?? ''} onChange={(e) => updateDraft(s.id, 'length', e.target.value)} /></td>
                      <td><input className="mc-cell mc-cell-xs" type="number" step="0.5" min="0.5" value={d.breadth ?? ''} onChange={(e) => updateDraft(s.id, 'breadth', e.target.value)} /></td>
                      <td><input className="mc-cell mc-cell-xs" type="number" step="0.5" min="0.5" value={d.height ?? ''} onChange={(e) => updateDraft(s.id, 'height', e.target.value)} /></td>
                      <td>
                        <button
                          type="button"
                          className={`mc-stock-btn ${isInStock ? 'is-in' : 'is-out'}`}
                          aria-pressed={isInStock}
                          disabled={stockBusyId === s.id}
                          onClick={() => toggleStockNow(s)}
                          title="Click to switch In stock / Out of stock immediately"
                        >
                          <i aria-hidden="true" />
                          <span>{stockBusyId === s.id ? 'Saving…' : isInStock ? 'In stock' : 'Out of stock'}</span>
                        </button>
                      </td>
                      <td><button type="button" className="mc-mini" onClick={() => openEditor(s)}>Edit / Delete</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === 'orders' ? (
        <section className="mc-stack">
          <div className="mc-stats">
            <div className="mc-stat"><span className="fine">Total orders</span><strong>{stats.total}</strong></div>
            <div className="mc-stat"><span className="fine">Confirmed (to pack)</span><strong>{stats.toPack}</strong></div>
            <div className="mc-stat"><span className="fine">Pickup / Shipped</span><strong>{stats.pickups}</strong></div>
            <div className="mc-stat"><span className="fine">Confirmed revenue</span><strong>{rupees(stats.revenue)}</strong></div>
          </div>

          <div className="mc-toolbar">
            <div className="mc-chips">
              {[['all', 'All'], ['confirmed', 'Confirmed'], ['ready_to_pickup', 'Ready to Pick Up'], ['shipped', 'Shipped'], ['delivered', 'Delivered'], ['pending', 'Pending'], ['cancelled', 'Cancelled']].map(([val, lbl]) => (
                <button key={val} type="button" className="mc-chip" aria-pressed={orderFilter === val} onClick={() => setOrderFilter(val)}>{lbl}</button>
              ))}
            </div>
            <div className="mc-actions">
              <input className="mc-search" type="search" placeholder="Search order #, name, phone, PIN…" value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} />
              <button type="button" className="btn line" onClick={() => loadOrders()}><span>Refresh</span></button>
            </div>
          </div>

          {visibleOrders.length === 0 ? (
            <p className="fine">No orders match this filter yet.</p>
          ) : (
            <div className="mc-table-wrap">
              <table className="mc-table">
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Customer &amp; PIN</th>
                    <th>Snacks &amp; Total</th>
                    <th>Payment</th>
                    <th>Courier Pickup (Shiprocket)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleOrders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link className="mc-link" to={`/order/${encodeURIComponent(o.orderNumber)}`}><strong>{o.orderNumber}</strong></Link>
                        <div className="fine">{new Date(o.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                        <div className="fine">{o.appliedWeightKg} kg</div>
                      </td>
                      <td>
                        <strong>{o.customerName}</strong>
                        <div className="fine">{o.address ? `${o.address}, ` : ''}{o.town} · PIN {o.pin}</div>
                        {o.phone && <div className="fine">{o.phone}</div>}
                      </td>
                      <td>
                        {o.items.map((it) => <div key={`${o.id}-${it.sku}`}>{it.name} ({it.weight}) × {it.qty}</div>)}
                        <div className="fine">Total: <strong>{rupees(o.grandTotal ?? o.subtotal)}</strong></div>
                      </td>
                      <td>
                        <span className={`mc-pill ${o.paymentStatus === 'paid' || o.paymentStatus === 'cod_confirmed' ? 'mc-pill-ok' : ''}`}>
                          {o.paymentMode === 'cod' ? (o.paymentStatus === 'paid' ? 'COD collected' : 'COD') : o.paymentStatus === 'paid' ? 'Razorpay Paid' : 'Pending'}
                        </span>
                        {o.razorpayPaymentId && <div className="fine"><code>{o.razorpayPaymentId}</code></div>}
                        <div className="fine">WA Alert: {o.whatsappNotifiedAt ? 'Sent' : 'Not sent'}</div>
                      </td>
                      <td>
                        {o.pickupStatus === 'scheduled' && o.awbCode ? (
                          <div className="mc-stack-sm">
                            <span className="mc-pill mc-status-ready_to_pickup">Pickup Scheduled</span>
                            <div className="fine">{o.courierName} · <code>{o.awbCode}</code></div>
                            {o.labelUrl && <a className="mc-mini" href={o.labelUrl} target="_blank" rel="noreferrer">Download Label PDF</a>}
                          </div>
                        ) : (
                          <div className="mc-stack-sm">
                            <button type="button" className="mc-mini mc-mini-dark" disabled={saving} onClick={() => triggerReadyToPickup(o)}>Ready to Pick Up</button>
                            <button type="button" className="mc-mini" disabled={saving} onClick={() => resendWhatsApp(o)}>{o.whatsappNotifiedAt ? 'Resend WA Button' : 'Send WA Button'}</button>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="mc-stack-sm">
                          <select value={o.status} onChange={(e) => updateOrderStatus(o.id, e.target.value)} aria-label={`Status for ${o.orderNumber}`}>
                            <option value="pending">Pending</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="ready_to_pickup">Ready to Pick Up</option>
                            <option value="shipped">Shipped</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                          {o.status === 'delivered' && (
                            <button type="button" className="mc-mini" disabled={saving} onClick={() => sendReviewWhatsApp(o)}>
                              ★ Send Review WA
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.hasMoreOrders && (
            <button type="button" className="btn line" onClick={() => loadOrders({ before: visibleOrders[visibleOrders.length - 1].id })}><span>Show older orders</span></button>
          )}
        </section>
      ) : (
        <section className="mc-stack">
          {data.integrations && (
            <div className="mc-card">
              <h2>Integrations &amp; Webhook Status</h2>
              <div className="mc-int-grid">
                <div className="mc-int-item"><strong>Razorpay Checkout</strong><span className={`mc-pill ${data.integrations.razorpay ? 'mc-pill-ok' : ''}`}>{data.integrations.razorpay ? 'Configured' : 'Not set'}</span></div>
                <div className="mc-int-item"><strong>Shiprocket Courier</strong><span className={`mc-pill ${data.integrations.shiprocket ? 'mc-pill-ok' : ''}`}>{data.integrations.shiprocket ? 'Configured' : 'Not set'}</span></div>
                <div className="mc-int-item"><strong>Meta WhatsApp ({data.integrations.ownerWhatsApp})</strong><span className={`mc-pill ${data.integrations.whatsapp ? 'mc-pill-ok' : ''}`}>{data.integrations.whatsapp ? 'Configured' : 'Not set'}</span></div>
                <div className="mc-int-item"><strong>WhatsApp messages this month</strong><span className={`mc-pill ${data.integrations.whatsappSent < data.integrations.whatsappLimit ? 'mc-pill-ok' : ''}`}>{data.integrations.whatsappSent} / {data.integrations.whatsappLimit}</span></div>
                <div className="mc-int-item"><strong>Customer Email (SMTP)</strong><span className={`mc-pill ${data.integrations.email ? 'mc-pill-ok' : ''}`}>{data.integrations.email ? 'Configured' : 'Not set'}</span></div>
              </div>
              <p className="fine">WhatsApp Webhook: <code>{window.location.origin}/api/whatsapp-webhook</code> · Razorpay Webhook: <code>{window.location.origin}/api/razorpay-webhook</code></p>
            </div>
          )}
          <div className="mc-grid-2">
            <form className="mc-card mc-form" onSubmit={saveShippingSettings}>
              <h2>Shiprocket &amp; Packaging Settings</h2>
              <label>Pickup PIN code<input value={settingsForm.pickupPincode} maxLength={6} inputMode="numeric" onChange={(e) => setSettingsForm({ ...settingsForm, pickupPincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} /></label>
              <label>Packaging tare buffer (grams)<input type="number" min="0" value={settingsForm.packagingTareGrams} onChange={(e) => setSettingsForm({ ...settingsForm, packagingTareGrams: Number(e.target.value) })} /></label>
              <label>Free shipping threshold (₹, 0 = disabled)<input type="number" min="0" value={settingsForm.freeShippingThreshold} onChange={(e) => setSettingsForm({ ...settingsForm, freeShippingThreshold: Number(e.target.value) })} /></label>
              <label>
                Courier selection rule
                <select value={settingsForm.courierMode} onChange={(e) => setSettingsForm({ ...settingsForm, courierMode: e.target.value })}>
                  <option value="cheapest">Cheapest serviceable courier</option>
                  <option value="recommended">Shiprocket recommended courier</option>
                </select>
              </label>
              <label className="mc-check">
                <input type="checkbox" checked={Boolean(settingsForm.codEnabled)} onChange={(e) => setSettingsForm({ ...settingsForm, codEnabled: e.target.checked })} />
                <span>Allow Cash on Delivery (COD) alongside Razorpay</span>
              </label>
              <button type="submit" className="btn wide" disabled={saving}><span>{saving ? 'Saving…' : 'Save shipping settings'}</span></button>
            </form>

            <form className="mc-card mc-form" onSubmit={runRateTest}>
              <h2>Test Live Shiprocket Rate</h2>
              <label>
                Snack variant
                <select value={testSku} onChange={(e) => setTestSku(e.target.value)}>
                  {data.skus.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.weight} · {s.shipping?.weightGrams} g)</option>)}
                </select>
              </label>
              <div className="mc-row-2">
                <label>Quantity<input type="number" min="1" max="25" value={testQty} onChange={(e) => setTestQty(e.target.value)} /></label>
                <label>Destination PIN<input value={testPin} maxLength={6} inputMode="numeric" onChange={(e) => setTestPin(e.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
              </div>
              <button type="submit" className="btn line wide"><span>Check Shiprocket Rate</span></button>
              {testResult && (
                <div className="mc-rate-box">
                  {testResult.loading ? <p className="fine">Querying Shiprocket…</p> : testResult.serviceable ? (
                    <>
                      <strong>{testResult.rate === 0 ? 'Free Shipping' : rupees(testResult.rate)} · {testResult.courierName}</strong>
                      {testResult.etd && <p className="fine">Est. delivery: {testResult.etd}</p>}
                      <p className="fine">Actual: {testResult.actualWeightKg} kg · Volumetric: {testResult.volumetricWeightKg} kg · Billable slab: {testResult.appliedWeightKg} kg</p>
                    </>
                  ) : (
                    <p className="mc-err">{testResult.message || testResult.error || 'Not serviceable'}</p>
                  )}
                </div>
              )}
            </form>
          </div>
        </section>
      )}
    </div>
  )
}
