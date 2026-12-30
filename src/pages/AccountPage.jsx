import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { lastOrder } from '../lib/lastOrder'
import { rupees } from '../lib/order'
import { Link } from '../lib/router'
import { isValidPincode } from '../lib/shipping'

const BLANK_ADDRESS = { id: null, label: 'Home', fullName: '', phone: '', address: '', town: '', state: 'Kerala', pin: '', isDefault: true }

export function AccountPage() {
  const { user, isAdmin, loading, emailCode, signup, login, sendWhatsAppOtp, verifyWhatsAppOtp, logout, saveAddress, deleteAddress, setDefaultAddress } = useAuth()
  const [mode, setMode] = useState('whatsapp')
  const [form, setForm] = useState({ email: '', password: '', fullName: '', phone: '', address: '', town: '', pin: '' })
  const [otpPhone, setOtpPhone] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [otpName, setOtpName] = useState('')
  const [otpStep, setOtpStep] = useState('phone')
  const [otpMeta, setOtpMeta] = useState(null)
  const [otpLink, setOtpLink] = useState(null) // 'password': this number is on an email account; 'new': make a separate one
  const [otpPassword, setOtpPassword] = useState('')
  const [signupOtp, setSignupOtp] = useState(null) // set once the sign-up code is sent
  const [signupCode, setSignupCode] = useState('')
  const [verifyBy, setVerifyBy] = useState('whatsapp')
  const [cooldown, setCooldown] = useState(0)
  const [addressForm, setAddressForm] = useState(BLANK_ADDRESS)
  const [showAddrForm, setShowAddrForm] = useState(false)
  const [orders, setOrders] = useState([])
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const t = setInterval(() => setCooldown((c) => (c > 1 ? c - 1 : 0)), 1000)
    return () => clearInterval(t)
  }, [cooldown])

  const loadOrders = () => {
    setOrdersLoading(true)
    fetch('/api/orders', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : { orders: [] }))
      .then((d) => setOrders(d.orders || []))
      .catch(() => setOrders([]))
      .finally(() => setOrdersLoading(false))
  }

  useEffect(() => {
    setStatus(null)
    setError(null)
    if (!user) return
    const hasAddresses = Array.isArray(user.addresses) && user.addresses.length > 0
    setShowAddrForm(!hasAddresses)
    setAddressForm({ ...BLANK_ADDRESS, fullName: user.fullName || '', phone: user.phone || '', isDefault: !hasAddresses })
    loadOrders()
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogout = async () => {
    await logout()
    setMode('whatsapp')
    setOtpStep('phone')
    setOtpPhone('')
    setOtpCode('')
    setOtpName('')
    setOtpMeta(null)
    setOtpLink(null)
    setOtpPassword('')
    setSignupOtp(null)
    setSignupCode('')
    setCooldown(0)
    setStatus(null)
    setError(null)
  }

  if (loading) return <div className="mc-page"><p className="fine">Loading your account…</p></div>

  if (!user) {
    const recent = lastOrder()
    const byWhatsApp = verifyBy === 'whatsapp' || !emailCode
    const requestOtp = async (e) => {
      e?.preventDefault()
      setError(null)
      const digits = otpPhone.replace(/\D/g, '').slice(-10)
      if (!/^[6-9]\d{9}$/.test(digits)) { setError('Enter a valid 10-digit WhatsApp mobile number.'); return }
      setBusy(true)
      try {
        const res = await sendWhatsAppOtp(digits)
        setOtpPhone(digits)
        setOtpMeta(res)
        setOtpLink(null)
        setOtpPassword('')
        setOtpStep('code')
        setCooldown(res.cooldownSeconds || 60)
      } catch (err) { setError(err.message) }
      finally { setBusy(false) }
    }

    const submitOtpVerify = async (e) => {
      e.preventDefault()
      setError(null)
      const code = otpCode.replace(/\D/g, '')
      if (code.length !== 6) { setError('Enter the 6-digit OTP sent to your WhatsApp.'); return }
      setBusy(true)
      try {
        const res = await verifyWhatsAppOtp({
          phone: otpPhone, otp: code, fullName: otpName.trim(),
          ...(otpLink === 'password' && { password: otpPassword }), ...(otpLink === 'new' && { newAccount: true }),
        })
        if (res.needsPassword) setOtpLink('password')
      }
      catch (err) { setError(err.message) }
      finally { setBusy(false) }
    }

    const submitAuth = async (e) => {
      e.preventDefault()
      setError(null)
      setBusy(true)
      try {
        if (mode === 'login') await login({ email: form.email, password: form.password })
        else {
          if (form.pin && !isValidPincode(form.pin)) throw new Error('Enter a valid 6-digit PIN code.')
          if (!/^[6-9]\d{9}$/.test(form.phone) && (byWhatsApp || form.phone)) throw new Error('Enter a valid 10-digit WhatsApp mobile number.')
          if (signupOtp && signupCode.length !== 6) throw new Error('Enter the 6-digit code we sent you.')
          await sendSignup(signupOtp ? signupCode : '')
        }
      } catch (err) { setError(err.message) }
      finally { setBusy(false) }
    }

    const sendSignup = async (otp) => {
      const res = await signup({ ...form, verifyBy: byWhatsApp ? 'whatsapp' : 'email', ...(otp && { otp }) })
      if (!res.needsOtp) return
      setSignupOtp(res)
      setSignupCode('')
      setCooldown(res.cooldownSeconds || 60)
    }

    const resendSignupOtp = async () => {
      setError(null)
      setBusy(true)
      try { await sendSignup('') }
      catch (err) { setError(err.message) }
      finally { setBusy(false) }
    }

    return (
      <div className="mc-page mc-page-narrow">
        <Link className="mc-link" to="/">← Back to Mama Coco</Link>
        {recent && (
          <div className="mc-card">
            <p>Ordered as a guest? <Link className="mc-link" to={recent.path}>See order #{recent.number}</Link></p>
          </div>
        )}
        <div className="mc-card">
          <div className="mc-chips" role="group" aria-label="Sign in method">
            <button type="button" className="mc-chip" aria-pressed={mode === 'whatsapp'} onClick={() => { setMode('whatsapp'); setError(null) }}>WhatsApp OTP</button>
            <button type="button" className="mc-chip" aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setError(null) }}>Email sign in</button>
            <button type="button" className="mc-chip" aria-pressed={mode === 'signup'} onClick={() => { setMode('signup'); setError(null) }}>Create account</button>
          </div>

          {mode === 'whatsapp' ? (
            <>
              <h1>Sign in with WhatsApp OTP</h1>
              <p className="fine">Enter your 10-digit WhatsApp number to receive a 6-digit login code — works for both returning and new customers.</p>
              {otpStep === 'phone' ? (
                <form className="mc-form" onSubmit={requestOtp}>
                  <label>
                    WhatsApp mobile number
                    <div className="mc-phone-wrap">
                      <span>+91</span>
                      <input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder="9876543210" required value={otpPhone} onChange={(e) => setOtpPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
                    </div>
                  </label>
                  {error && <p className="mc-err" role="alert">{error}</p>}
                  <button type="submit" className="btn wide" disabled={busy}><span>{busy ? 'Sending OTP…' : 'Send OTP on WhatsApp'}</span></button>
                </form>
              ) : (
                <form className="mc-form" onSubmit={submitOtpVerify}>
                  <div className="mc-otp-banner">
                    <span>OTP sent on WhatsApp to <strong>+91 {otpPhone}</strong></span>
                    <button type="button" className="mc-link" onClick={() => { setOtpStep('phone'); setOtpCode(''); setOtpMeta(null); setOtpLink(null); setError(null) }}>Change number</button>
                  </div>
                  {otpMeta?.devMode && otpMeta?.devOtp && (
                    <p className="mc-ok" role="status">Local dev preview (Meta token not in <code>.env</code>): Test OTP is <strong>{otpMeta.devOtp}</strong></p>
                  )}
                  {otpMeta && (!otpMeta.isExistingUser || otpLink === 'new') && (
                    <label>Your name (optional)<input value={otpName} onChange={(e) => setOtpName(e.target.value)} autoComplete="name" placeholder="e.g. Anitha Nair" /></label>
                  )}
                  <label>
                    6-digit WhatsApp OTP
                    <input className="mc-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" required value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                  </label>
                  {otpLink === 'password' && (
                    <>
                      <p className="mc-ok" role="status">This number is on an account you made with email. Enter that password once. Next time the OTP is enough.</p>
                      <label>Your account password<input type="password" autoComplete="current-password" autoFocus required value={otpPassword} onChange={(e) => setOtpPassword(e.target.value)} /></label>
                      <button type="button" className="mc-link" onClick={() => { setOtpLink('new'); setError(null) }}>Not my account. Make a new one</button>
                    </>
                  )}
                  {error && <p className="mc-err" role="alert">{error}</p>}
                  <div className="mc-actions">
                    <button type="submit" className="btn" disabled={busy}><span>{busy ? 'Verifying…' : 'Verify & Sign in'}</span></button>
                    <button type="button" className="btn line" disabled={busy || cooldown > 0} onClick={requestOtp}><span>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}</span></button>
                  </div>
                </form>
              )}
            </>
          ) : mode === 'signup' && signupOtp ? (
            <>
              <h1>Enter your code</h1>
              <form className="mc-form" onSubmit={submitAuth}>
                <div className="mc-otp-banner">
                  <span>Code sent {byWhatsApp ? 'on WhatsApp' : 'by email'} to <strong>{signupOtp.sentTo}</strong></span>
                  <button type="button" className="mc-link" onClick={() => { setSignupOtp(null); setSignupCode(''); setError(null) }}>Change details</button>
                </div>
                {!byWhatsApp && <p className="fine">Not there? Look in your spam folder.</p>}
                {signupOtp.devOtp && <p className="mc-ok" role="status">Local dev preview (not set up in <code>.env</code>): Test code is <strong>{signupOtp.devOtp}</strong></p>}
                <label>
                  6-digit code
                  <input className="mc-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} placeholder="••••••" required value={signupCode} onChange={(e) => setSignupCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                </label>
                {error && <p className="mc-err" role="alert">{error}</p>}
                <div className="mc-actions">
                  <button type="submit" className="btn" disabled={busy}><span>{busy ? 'Please wait…' : 'Create account'}</span></button>
                  <button type="button" className="btn line" disabled={busy || cooldown > 0} onClick={resendSignupOtp}><span>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}</span></button>
                </div>
              </form>
            </>
          ) : (
            <>
              <h1>{mode === 'login' ? 'Sign in with Email' : 'Create your account'}</h1>
              <form className="mc-form" onSubmit={submitAuth}>
                {mode === 'signup' && <label>Full name<input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></label>}
                <label>Email<input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
                <label>Password<input type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
                {mode === 'signup' && (
                  <>
                    {emailCode && (
                      <div>
                        <p className="fine">Where should we send your code?</p>
                        <div className="mc-chips" role="group" aria-label="Where to send your code">
                          <button type="button" className="mc-chip" aria-pressed={byWhatsApp} onClick={() => { setVerifyBy('whatsapp'); setError(null) }}>WhatsApp</button>
                          <button type="button" className="mc-chip" aria-pressed={!byWhatsApp} onClick={() => { setVerifyBy('email'); setError(null) }}>Email</button>
                        </div>
                      </div>
                    )}
                    <label>
                      WhatsApp mobile number{byWhatsApp ? '' : ' (optional)'}
                      <div className="mc-phone-wrap">
                        <span>+91</span>
                        <input type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="9876543210" required={byWhatsApp} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(-10) })} />
                      </div>
                    </label>
                    <div className="mc-row-2">
                      <label>Town (optional)<input value={form.town} onChange={(e) => setForm({ ...form, town: e.target.value })} /></label>
                      <label>PIN (optional)<input value={form.pin} maxLength={6} inputMode="numeric" onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} /></label>
                    </div>
                  </>
                )}
                {error && <p className="mc-err" role="alert">{error}</p>}
                <button type="submit" className="btn wide" disabled={busy}><span>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : byWhatsApp ? 'Send code on WhatsApp' : 'Send code by email'}</span></button>
              </form>
            </>
          )}
        </div>
      </div>
    )
  }

  const addresses = Array.isArray(user.addresses) ? user.addresses : []

  const openAddAddress = () => {
    setError(null); setStatus(null)
    setAddressForm({ ...BLANK_ADDRESS, fullName: user.fullName || '', phone: user.phone || '', isDefault: addresses.length === 0 })
    setShowAddrForm(true)
  }

  const openEditAddress = (addr) => {
    setError(null); setStatus(null)
    setAddressForm({ id: addr.id, label: addr.label || 'Home', fullName: addr.fullName || '', phone: addr.phone || '', address: addr.address || '', town: addr.town || '', state: addr.state || 'Kerala', pin: addr.pin || '', isDefault: Boolean(addr.isDefault) })
    setShowAddrForm(true)
  }

  const submitAddress = async (e) => {
    e.preventDefault()
    setError(null); setStatus(null); setBusy(true)
    try {
      const wasEdit = Boolean(addressForm.id)
      await saveAddress(addressForm)
      setShowAddrForm(false)
      setStatus(wasEdit ? 'Address updated! Your snackBox will use this saved address.' : 'Address saved! Select it in one click during checkout.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return (
    <div className="mc-page">
      <div className="mc-page-head">
        <div>
          <Link className="mc-link" to="/">← Back to Mama Coco</Link>
          <h1>Hello, {user.fullName || user.email || `+91 ${user.phone}`}</h1>
          <p className="fine">{[user.email, user.phone ? `+91 ${user.phone.replace(/\D/g, '').slice(-10)}` : null, isAdmin ? 'Admin' : null].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="mc-actions">
          {isAdmin && <Link className="btn" to="/admin"><span>Open Admin Panel</span></Link>}
          <button type="button" className="btn line" onClick={handleLogout}><span>Sign out</span></button>
        </div>
      </div>

      <div className="mc-grid-2">
        <section className="mc-card">
          <div className="mc-card-head">
            <div>
              <h2>Saved delivery addresses</h2>
              <p className="fine">Select any address in 1 click inside your snackBox.</p>
            </div>
            {!showAddrForm && <button type="button" className="mc-mini mc-mini-dark" onClick={openAddAddress}>+ Add address</button>}
          </div>

          {error && <p className="mc-err" role="alert">{error}</p>}
          {status && <p className="mc-ok" role="status">{status}</p>}

          {addresses.length > 0 && (
            <ul className="mc-addr-list">
              {addresses.map((addr) => (
                <li key={addr.id} className={`mc-addr-card ${addr.isDefault ? 'is-default' : ''}`}>
                  <div className="mc-card-head">
                    <div className="mc-badges">
                      <strong>{addr.label || 'Home'}</strong>
                      {addr.isDefault && <span className="mc-pill mc-pill-ok">Default</span>}
                    </div>
                    <div className="mc-badges">
                      <button type="button" className="mc-mini" disabled={busy} onClick={() => openEditAddress(addr)}>Update</button>
                      {!addr.isDefault && <button type="button" className="mc-mini" disabled={busy} onClick={() => setDefaultAddress(addr.id).then(() => setStatus('Default address updated.'))}>Set default</button>}
                      {addresses.length > 1 && <button type="button" className="mc-mini" disabled={busy} onClick={() => deleteAddress(addr.id).then(() => setStatus('Address removed.'))}>Delete</button>}
                    </div>
                  </div>
                  <p><strong>{addr.fullName}</strong> · +91 {String(addr.phone || '').replace(/\D/g, '').slice(-10)}</p>
                  <p className="fine">{addr.address}, {addr.town}, {addr.state || 'Kerala'} — PIN {addr.pin}</p>
                </li>
              ))}
            </ul>
          )}

          {showAddrForm && (
            <form className="mc-form mc-addr-form" onSubmit={submitAddress}>
              <div className="mc-card-head">
                <h3>{addressForm.id ? 'Update address' : 'Add delivery address'}</h3>
                {addresses.length > 0 && <button type="button" className="mc-mini" onClick={() => setShowAddrForm(false)}>Cancel</button>}
              </div>
              <div className="mc-chips" role="group" aria-label="Address label">
                {['Home', 'Work', 'Other'].map((lbl) => (
                  <button key={lbl} type="button" className="mc-chip" aria-pressed={addressForm.label === lbl} onClick={() => setAddressForm({ ...addressForm, label: lbl })}>{lbl}</button>
                ))}
              </div>
              <div className="mc-row-2">
                <label>Full name<input required value={addressForm.fullName} onChange={(e) => setAddressForm({ ...addressForm, fullName: e.target.value })} /></label>
                <label>Mobile (10 digits)<input required inputMode="tel" maxLength={13} value={addressForm.phone} onChange={(e) => setAddressForm({ ...addressForm, phone: e.target.value })} /></label>
              </div>
              <label>House / Street address<input required value={addressForm.address} onChange={(e) => setAddressForm({ ...addressForm, address: e.target.value })} /></label>
              <div className="mc-row-2">
                <label>Town / City<input required value={addressForm.town} onChange={(e) => setAddressForm({ ...addressForm, town: e.target.value })} /></label>
                <label>PIN code<input required value={addressForm.pin} maxLength={6} inputMode="numeric" onChange={(e) => setAddressForm({ ...addressForm, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} /></label>
              </div>
              <label>State<input required value={addressForm.state} onChange={(e) => setAddressForm({ ...addressForm, state: e.target.value })} /></label>
              <label className="mc-check">
                <input type="checkbox" checked={Boolean(addressForm.isDefault)} onChange={(e) => setAddressForm({ ...addressForm, isDefault: e.target.checked })} />
                <span>Set as default delivery address</span>
              </label>
              <button type="submit" className="btn wide" disabled={busy}><span>{busy ? 'Saving…' : addressForm.id ? 'Update address' : 'Save address'}</span></button>
            </form>
          )}
        </section>

        <section className="mc-card">
          <div className="mc-card-head">
            <div>
              <h2>Your orders ({orders.length})</h2>
              <p className="fine">Click any order to view its separate full details &amp; tracking page.</p>
            </div>
            <button type="button" className="mc-mini" disabled={ordersLoading} onClick={loadOrders}>{ordersLoading ? 'Refreshing…' : 'Refresh'}</button>
          </div>
          {ordersLoading ? (
            <p className="fine">Loading orders…</p>
          ) : orders.length === 0 ? (
            <div className="mc-empty">
              <p className="fine">No orders yet. Fill your snackBox to place your first order!</p>
              <Link className="btn line" to="/shop"><span>Browse snacks</span></Link>
            </div>
          ) : (
            <ul className="mc-order-list">
              {orders.map((order) => {
                const totalQty = (order.items || []).reduce((s, it) => s + Number(it.qty || 1), 0)
                const firstItem = order.items?.[0]?.name || 'Mama Coco snacks'
                const itemSummary = order.items?.length > 1 ? `${firstItem} + ${order.items.length - 1} more` : firstItem
                return (
                  <li key={order.id}>
                    <Link className="mc-order-card" to={`/order/${encodeURIComponent(order.orderNumber)}`}>
                      <div className="mc-card-head">
                        <strong>{order.orderNumber}</strong>
                        <span className={`mc-pill mc-status-${order.status}`}>{order.status.replace(/_/g, ' ')}</span>
                      </div>
                      <p className="mc-order-items-line">{itemSummary} <span className="fine">({totalQty} {totalQty === 1 ? 'pack' : 'packs'})</span></p>
                      <p className="fine">
                        {new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        {' · '}
                        {order.paymentMode === 'cod' ? 'Cash on Delivery' : order.paymentStatus === 'paid' ? 'Paid via Razorpay' : 'Payment not completed'}
                        {order.awbCode ? ` · AWB ${order.awbCode}` : ''}
                      </p>
                      <div className="mc-order-foot">
                        <strong>{rupees(order.grandTotal ?? order.subtotal)}</strong>
                        <span className="mc-link">View full details →</span>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
