// Server-only Shiprocket API client for Mama Coco (9.5-day JWT cache, 401 retry, pickup & tracking).

const LOGIN_URL = 'https://apiv2.shiprocket.in/v1/external/auth/login'
const SERVICEABILITY_URL = 'https://apiv2.shiprocket.in/v1/external/courier/serviceability/'
const TOKEN_TTL_MS = 228 * 60 * 60 * 1000
const INDIA_MS = 5.5 * 3_600_000

// Where the login token is kept: memory on a PC, the database on the live site, where the process can restart.
let memory = { token: null, until: 0 }
let store = {
  load: () => (Date.now() < memory.until ? memory.token : null),
  save: (token, ttlMs) => { memory = { token, until: Date.now() + ttlMs } },
}
export function setTokenStore(other) { store = other }
let inflightLogin = null

/** staleToken: the token Shiprocket just refused, if any. Many buyers at once share one login. */
export async function getShiprocketToken(env, staleToken = null) {
  const email = (env.SHIPROCKET_EMAIL || '').trim()
  const password = (env.SHIPROCKET_PASSWORD || '').trim()
  if (!email || !password) {
    const err = new Error('SHIPROCKET_NOT_CONFIGURED')
    err.code = 'SHIPROCKET_NOT_CONFIGURED'
    throw err
  }
  const saved = await store.load()
  if (saved && saved !== staleToken) return saved

  if (!inflightLogin) {
    inflightLogin = (async () => {
      const res = await fetch(LOGIN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(8000),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.token) throw new Error(data.message || `Shiprocket auth failed (HTTP ${res.status})`)
      await store.save(data.token, TOKEN_TTL_MS)
      return data.token
    })().finally(() => { inflightLogin = null })
  }
  return inflightLogin
}

export async function fetchShiprocketRate(env, params) {
  const query = new URLSearchParams({
    pickup_postcode: String(params.pickupPostcode),
    delivery_postcode: String(params.deliveryPostcode),
    weight: String(params.weight),
    cod: params.cod ? '1' : '0',
    length: String(params.length),
    breadth: String(params.breadth),
    height: String(params.height),
  })
  const url = `${SERVICEABILITY_URL}?${query.toString()}`
  let token = await getShiprocketToken(env)
  let res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
  if (res.status === 401) {
    token = await getShiprocketToken(env, token)
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.message || `Shiprocket serviceability failed (HTTP ${res.status})`)

  const companies = data?.data?.available_courier_companies
  if (!Array.isArray(companies) || companies.length === 0) return { serviceable: false }

  const recommendedId = data?.data?.recommended_courier_company_id
  let chosen = null
  if (params.courierMode === 'recommended' && recommendedId != null) {
    chosen = companies.find((c) => String(c.courier_company_id) === String(recommendedId)) || null
  }
  if (!chosen) {
    chosen = [...companies].sort((a, b) => {
      const ra = Number(a.rate ?? (Number(a.freight_charge || 0) + Number(a.cod_charges || 0)))
      const rb = Number(b.rate ?? (Number(b.freight_charge || 0) + Number(b.cod_charges || 0)))
      return ra - rb
    })[0]
  }
  const rate = Math.max(0, Math.ceil(Number(chosen.rate ?? (Number(chosen.freight_charge || 0) + Number(chosen.cod_charges || 0)))))
  return {
    serviceable: true,
    rate,
    courierCompanyId: chosen.courier_company_id != null ? Number(chosen.courier_company_id) : null,
    courierName: String(chosen.courier_name || 'Courier'),
    etd: String(chosen.etd || ''),
    estimatedDays: chosen.estimated_delivery_days != null ? Number(chosen.estimated_delivery_days) : null,
  }
}

async function shiprocketPost(env, endpoint, body) {
  const url = `https://apiv2.shiprocket.in/v1/external/${endpoint.replace(/^\//, '')}`
  let token = await getShiprocketToken(env)
  let res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })
  if (res.status === 401) {
    token = await getShiprocketToken(env, token)
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    })
  }
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

/** save(fields) keeps each finished step, so a retry after a failure never creates a second shipment. */
export async function dispatchShiprocketPickup(env, order, save = async () => {}) {
  let srOrderId = order.shiprocketOrderId || null
  let shipmentId = order.shiprocketShipmentId || null
  let awbCode = order.awbCode || null
  let courierName = order.courierName || null
  let pickupStatus = order.pickupStatus || null
  let pickupScheduledDate = order.pickupScheduledDate || null
  let labelUrl = order.labelUrl || null

  if (!shipmentId) {
    const parts = String(order.customerName || 'Customer').trim().split(/\s+/)
    const digitsPhone = String(order.phone || '').replace(/\D/g, '').slice(-10) || '7558888422'
    const orderDate = new Date(new Date(order.createdAt || Date.now()).getTime() + INDIA_MS).toISOString().slice(0, 16).replace('T', ' ')
    const createRes = await shiprocketPost(env, 'orders/create/adhoc', {
      order_id: order.orderNumber,
      order_date: orderDate,
      pickup_location: (env.SHIPROCKET_PICKUP_LOCATION || 'Primary').trim(),
      billing_customer_name: parts[0] || 'Customer',
      billing_last_name: parts.slice(1).join(' ') || '.',
      billing_address: order.address || order.town || 'Kerala',
      billing_city: order.town || 'Perumbavoor',
      billing_pincode: String(order.pin || ''),
      billing_state: order.state || 'Kerala',
      billing_country: 'India',
      billing_email: order.email || 'info@mamacocofoods.com',
      billing_phone: digitsPhone,
      shipping_is_billing: true,
      order_items: (order.items || []).map((it) => ({
        name: `${it.name} (${it.weight})`.slice(0, 150),
        sku: String(it.sku || 'mc-snack').slice(0, 50),
        units: Math.max(1, Number(it.qty) || 1),
        selling_price: Math.max(1, Number(it.price) || 0),
      })),
      payment_method: order.paymentMode === 'cod' ? 'COD' : 'Prepaid',
      shipping_charges: Number(order.shippingFee || 0),
      sub_total: Math.max(1, Number(order.subtotal || 0)),
      length: Math.max(1, Number(order.parcelLengthCm || 14)),
      breadth: Math.max(1, Number(order.parcelBreadthCm || 10)),
      height: Math.max(1, Number(order.parcelHeightCm || 6)),
      weight: Math.max(0.5, Number(order.appliedWeightKg || 0.5)),
    })
    if (!createRes.ok || !createRes.data?.shipment_id) {
      throw new Error(createRes.data?.message || 'Shiprocket could not create shipment order.')
    }
    srOrderId = Number(createRes.data.order_id || 0)
    shipmentId = Number(createRes.data.shipment_id)
    await save({ shiprocketOrderId: srOrderId, shiprocketShipmentId: shipmentId })
  }

  if (!awbCode) {
    const awbPayload = { shipment_id: shipmentId }
    if (order.courierCompanyId) awbPayload.courier_id = Number(order.courierCompanyId)
    let awbRes = await shiprocketPost(env, 'courier/assign/awb', awbPayload)
    if ((!awbRes.ok || !awbRes.data?.response?.data?.awb_code) && awbPayload.courier_id) {
      awbRes = await shiprocketPost(env, 'courier/assign/awb', { shipment_id: shipmentId })
    }
    const awbData = awbRes.data?.response?.data || {}
    if (!awbData.awb_code) throw new Error(awbRes.data?.message || awbData.awb_assign_error || 'Shiprocket AWB assignment failed.')
    awbCode = String(awbData.awb_code)
    if (awbData.courier_name) courierName = String(awbData.courier_name)
    await save({ awbCode, courierName })
  }

  if (pickupStatus !== 'scheduled') {
    const pickupRes = await shiprocketPost(env, 'courier/generate/pickup', { shipment_id: [shipmentId] })
    if (!pickupRes.ok) throw new Error(pickupRes.data?.message || 'Shiprocket pickup request failed.')
    pickupStatus = 'scheduled'
    pickupScheduledDate = String(pickupRes.data?.response?.pickup_scheduled_date || new Date(Date.now() + INDIA_MS).toISOString().slice(0, 10))
  }

  if (!labelUrl) {
    const labelRes = await shiprocketPost(env, 'courier/generate/label', { shipment_id: [shipmentId] })
    if (labelRes.ok && labelRes.data?.label_url) labelUrl = String(labelRes.data.label_url)
  }

  return {
    ok: true,
    orderNumber: order.orderNumber,
    shiprocketOrderId: srOrderId,
    shipmentId,
    awbCode,
    courierName,
    pickupStatus,
    pickupScheduledDate,
    labelUrl,
    status: 'ready_to_pickup',
  }
}

export async function trackShiprocketAwb(env, awbCode) {
  const code = String(awbCode || '').trim()
  if (!code) return { available: false }
  const url = `https://apiv2.shiprocket.in/v1/external/courier/track/awb/${encodeURIComponent(code)}`
  let token = await getShiprocketToken(env)
  let res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
  if (res.status === 401) {
    token = await getShiprocketToken(env, token)
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) return { available: false, error: data?.message || 'Tracking unavailable right now' }
  const td = data?.tracking_data || {}
  const shipment = Array.isArray(td.shipment_track) ? (td.shipment_track[0] || {}) : {}
  const activities = Array.isArray(td.shipment_track_activities) ? td.shipment_track_activities : []
  return {
    available: true,
    trackStatus: td.track_status ?? null,
    currentStatus: String(shipment.current_status || td.shipment_status || ''),
    courierName: String(shipment.courier_name || ''),
    edd: String(shipment.edd || ''),
    deliveredDate: String(shipment.delivered_date || ''),
    trackUrl: String(td.track_url || `https://shiprocket.co/tracking/${encodeURIComponent(code)}`),
    activities: activities.slice(0, 15).map((a) => ({
      date: String(a.date || ''),
      status: String(a['sr-status-label'] || a.status || ''),
      activity: String(a.activity || ''),
      location: String(a.location || ''),
    })),
  }
}
