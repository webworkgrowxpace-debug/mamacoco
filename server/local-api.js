// API for the Vite dev server on a PC. The live site uses server/live with MySQL; keep both in step.
// Persists catalog edits, persistent login sessions, addresses, and orders in data/local-db.json.

import crypto from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { ALL_SKUS } from '../src/data/products.js'
import { calculateParcelMetrics, isValidPincode } from '../src/lib/shipping.js'
import { fetchShiprocketRate, dispatchShiprocketPickup, trackShiprocketAwb } from './shiprocket.js'
import { isWhatsAppConfigured, whatsAppUsage, sendOwnerOrderAlert, sendOwnerText, sendWhatsAppLoginOtp, sendCustomerOrderWhatsApp, buildDeliveredReviewWaUrl } from './whatsapp.js'
import { isEmailConfigured, sendCustomerOrderEmail, sendSignupCodeEmail } from './mailer.js'

const DB_PATH = 'data/local-db.json'
const COOKIE_NAME = 'mamacoco_dev_sid'
const devOtpStore = new Map()
const otpSends = new Map()
const OTP_GAP = 60
const OTP_PER_HOUR = 3
const OTP_PER_DAY = 6
const OTP_PER_HOUR_IP = 20

// Counts this OTP request, or says why it must wait. Counted before sending, so requests sent together cannot slip past.
function reserveOtp(phone, ip) {
  const now = Date.now()
  const phoneKey = `phone|${phone}`
  const ipKey = `ip|${ip}`
  const recent = (key) => (otpSends.get(key) || []).filter((t) => now - t < 86_400_000)
  const inHour = (list) => list.filter((t) => now - t < 3_600_000).length
  const mine = recent(phoneKey)
  const theirs = recent(ipKey)
  const wait = mine.length ? OTP_GAP - Math.floor((now - mine.at(-1)) / 1000) : 0
  if (wait > 0) return { error: `Please wait ${wait}s before requesting another OTP.`, retryAfter: wait }
  if (mine.length >= OTP_PER_DAY) return { error: 'OTP limit for today reached for this number. Please try again tomorrow or sign in with email.' }
  if (inHour(mine) >= OTP_PER_HOUR || inHour(theirs) >= OTP_PER_HOUR_IP) return { error: 'Too many OTP requests. Please try again in an hour or sign in with email.' }
  otpSends.set(phoneKey, [...mine, now])
  otpSends.set(ipKey, [...theirs, now])
  return { undo: () => [phoneKey, ipKey].forEach((key) => { const l = otpSends.get(key); l.splice(l.indexOf(now), 1) }) }
}
const loginFails = new Map()
const bookingNow = new Set()
const MAX_QTY = 50
// One shared copy for every request, so two orders at the same moment cannot overwrite each other.
let memoryDb = null
let memoryDbTime = 0

function normalizePhone10(raw) {
  let d = String(raw || '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

function verifyPassword(password, stored) {
  const [salt, key] = String(stored || '').split(':')
  if (!salt || !key) return false
  const derived = crypto.scryptSync(password, salt, 64)
  const keyBuf = Buffer.from(key, 'hex')
  return keyBuf.length === derived.length && crypto.timingSafeEqual(keyBuf, derived)
}

function orderReceiptToken(env, orderNumber) {
  const secret = (env.RAZORPAY_KEY_SECRET || env.WHATSAPP_VERIFY_TOKEN || 'mamacoco_receipt_secret').trim()
  return crypto.createHmac('sha256', secret).update(`receipt:${orderNumber}`).digest('hex').slice(0, 24)
}

function buildSiteOrigin(env, req) {
  const configured = (env.SITE_URL || '').trim().replace(/\/+$/, '')
  return configured || `http://${req.headers.host || 'localhost:5188'}`
}

function buildOrderUrl(env, req, orderNumber) {
  const base = buildSiteOrigin(env, req)
  return `${base}/order/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(orderReceiptToken(env, orderNumber))}`
}

function createInitialDb(env) {
  const adminEmail = (env.ADMIN_EMAIL || 'admin@mamacoco.in').trim().toLowerCase()
  const adminPassword = (env.ADMIN_PASSWORD || 'admin123').trim()

  const skus = ALL_SKUS.map((p, idx) => ({
    id: p.id,
    of: p.of || null,
    name: p.name,
    category: p.category,
    weight: p.weight,
    price: p.price ?? null,
    made: p.made || null,
    line: p.line || '',
    note: p.note || '',
    veg: Boolean(p.veg),
    egg: Boolean(p.egg),
    inStock: p.inStock !== false,
    isActive: p.isActive !== false,
    imageUrl: p.pack?.file ? `/img/packs/${p.pack.file}.webp` : null,
    sortOrder: idx + 1,
    shipping: { ...p.shipping },
  }))

  return {
    nextUserId: 2,
    nextOrderId: 1,
    sessions: {},
    skus,
    users: [
      {
        id: 1,
        email: adminEmail,
        passwordHash: hashPassword(adminPassword),
        role: 'admin',
        fullName: 'Mama Coco Admin',
        phone: '7558888422',
        address: 'Mama Coco Food Products, Home Based Unit, Chelamattom',
        town: 'Perumbavoor',
        pin: '683550',
        addresses: [
          {
            id: 1,
            label: 'Home',
            fullName: 'Mama Coco Admin',
            phone: '7558888422',
            address: 'Mama Coco Food Products, Home Based Unit, Chelamattom',
            town: 'Perumbavoor',
            state: 'Kerala',
            pin: '683550',
            isDefault: true,
          },
        ],
        createdAt: new Date().toISOString(),
      },
    ],
    orders: [],
    reviews: [],
    shippingSettings: {
      pickupPincode: (env.PICKUP_PINCODE || '683550').trim(),
      packagingTareGrams: Number(env.PACKAGING_TARE_GRAMS || 60),
      freeShippingThreshold: Number(env.FREE_SHIPPING_THRESHOLD || 0),
      courierMode: 'cheapest',
      codEnabled: true,
    },
  }
}

function loadDb(env) {
  if (!existsSync(DB_PATH)) {
    mkdirSync('data', { recursive: true })
    const initial = createInitialDb(env)
    saveDb(initial)
    return initial
  }
  const changed = statSync(DB_PATH).mtimeMs
  if (!memoryDb || changed !== memoryDbTime) {
    memoryDb = JSON.parse(readFileSync(DB_PATH, 'utf8'))
    memoryDbTime = changed
  }
  return memoryDb
}

function saveDb(db) {
  mkdirSync('data', { recursive: true })
  writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8')
  memoryDb = db
  memoryDbTime = statSync(DB_PATH).mtimeMs
}

function parseCookies(req) {
  const out = {}
  const header = req.headers.cookie || ''
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k) out[k] = decodeURIComponent(v.join('='))
  }
  return out
}

function ensureUserAddresses(u) {
  if (!Array.isArray(u.addresses)) {
    u.addresses = []
    if (u.town && isValidPincode(u.pin)) {
      u.addresses.push({
        id: 1,
        label: 'Home',
        fullName: u.fullName || 'Customer',
        phone: normalizePhone10(u.phone || ''),
        address: u.address || u.town,
        town: u.town,
        state: 'Kerala',
        pin: u.pin,
        isDefault: true,
      })
    }
  }
  return u.addresses
}

function syncDefaultAddress(u) {
  const list = ensureUserAddresses(u)
  if (list.length === 0) return
  let def = list.find((a) => a.isDefault)
  if (!def) {
    def = list[0]
    def.isDefault = true
  }
  u.fullName = def.fullName
  u.phone = def.phone
  u.address = def.address
  u.town = def.town
  u.pin = def.pin
}

function publicUser(u) {
  if (!u) return null
  const email = String(u.email || '')
  const addresses = [...ensureUserAddresses(u)].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || b.id - a.id)
  return {
    id: u.id,
    email: email.endsWith('@phone.mamacoco.in') ? '' : email,
    role: u.role,
    fullName: u.fullName || '',
    phone: u.phone || '',
    address: u.address || '',
    town: u.town || '',
    pin: u.pin || '',
    addresses,
  }
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => resolve(raw))
    req.on('error', reject)
  })
}

async function readJson(req) {
  const raw = await readRawBody(req)
  if (!raw.trim()) return {}
  return JSON.parse(raw)
}

function sendJson(res, payload, status = 200, extraHeaders = {}) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v)
  res.end(JSON.stringify(payload))
}

const ownsOrder = (user, o) => Boolean(user && (o.userId === user.id || (user.verifiedPhone && normalizePhone10(o.phone) === user.verifiedPhone)))
const isPayable = (o) => o.paymentStatus === 'paid' || o.paymentStatus === 'cod_confirmed'

function newOrderNumber(db) {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  const stamp = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '')
  for (;;) {
    const number = `MC-${stamp}-${Array.from({ length: 6 }, () => chars[crypto.randomInt(32)]).join('')}`
    if (!db.orders.some((o) => o.orderNumber === number)) return number
  }
}

function getSessionUser(req, db) {
  const sid = parseCookies(req)[COOKIE_NAME]
  const userId = sid && db.sessions ? db.sessions[sid] : null
  if (!userId) return null
  return db.users.find((u) => u.id === userId) || null
}

function setSessionCookie(db, userId) {
  const sid = crypto.randomBytes(24).toString('hex')
  if (!db.sessions || typeof db.sessions !== 'object') db.sessions = {}
  db.sessions[sid] = userId
  saveDb(db)
  return `${COOKIE_NAME}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 86400}`
}

// Same rule as server/live/auth.js: a typed number opens an email account only in a browser that has used
// the account's password, or after its password is given once.
const isPhoneOnly = (u) => u.email.endsWith('@phone.mamacoco.in')
const knownMark = (u) => `${u.id}.${crypto.createHmac('sha256', u.passwordHash).update(`known:${u.id}`).digest('hex')}`
const knownCookie = (u) => `mamacoco_known=${knownMark(u)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 86400}`
const accountsNaming = (db, phone) => db.users.filter((u) => !u.verifiedPhone && !isPhoneOnly(u) && normalizePhone10(u.phone) === phone)
function linkPhone(db, user, phone, otpAccount) {
  if (otpAccount) {
    for (const o of db.orders || []) if (o.userId === otpAccount.id) o.userId = user.id
    for (const v of db.reviews || []) if (v.userId === otpAccount.id) v.userId = user.id
    const list = ensureUserAddresses(user)
    const start = list.reduce((m, a) => Math.max(m, a.id), 0)
    ensureUserAddresses(otpAccount).forEach((a, i) => list.push({ ...a, id: start + i + 1, isDefault: a.isDefault && start === 0 }))
    for (const [sid, id] of Object.entries(db.sessions || {})) if (id === otpAccount.id) delete db.sessions[sid]
    db.users = db.users.filter((u) => u !== otpAccount)
  }
  user.verifiedPhone = phone
}

/** Without a WhatsApp token in .env the code is shown on the page instead (dev). */
async function sendDevOtp(env, phone, email = null) {
  const otp = String(crypto.randomInt(100000, 1000000))
  const sent = email ? await sendSignupCodeEmail(env, email, otp) : await sendWhatsAppLoginOtp(env, phone, otp)
  if (!sent.ok && !sent.unconfigured) return sent
  devOtpStore.set(phone, { otpHash: hashPassword(otp), attempts: 0, expiresAt: Date.now() + 300_000 })
  return { ok: true, dev: sent.ok ? {} : { devMode: true, devOtp: otp } }
}
function checkDevOtp(phone, code) {
  const otp = String(code || '').replace(/\D/g, '')
  if (otp.length !== 6) return { error: 'Enter the 6-digit code.', status: 400 }
  const rec = devOtpStore.get(phone)
  if (!rec || Date.now() > rec.expiresAt) { devOtpStore.delete(phone); return { error: 'OTP expired or not found.', status: 400 } }
  if (rec.attempts >= 5) return { error: 'Too many incorrect attempts. Please request a new OTP.', status: 429 }
  if (!verifyPassword(otp, rec.otpHash)) { rec.attempts++; return { error: 'Incorrect OTP. Please try again.', status: 401 } }
  return null
}

async function createRazorpayOrder(env, amountPaise, receipt, notes = {}) {
  const keyId = (env.RAZORPAY_KEY_ID || '').trim()
  const keySecret = (env.RAZORPAY_KEY_SECRET || '').trim()
  if (!keyId || !keySecret) {
    const err = new Error('RAZORPAY_NOT_CONFIGURED')
    err.code = 'RAZORPAY_NOT_CONFIGURED'
    throw err
  }
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64')
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
    signal: AbortSignal.timeout(10000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.id) throw new Error(data?.error?.description || `Razorpay error (HTTP ${res.status})`)
  return { order: data, keyId }
}

function validateCustomerDetails(body) {
  const name = String(body.name || '').trim()
  const phone = normalizePhone10(body.phone || '')
  const email = String(body.email || '').trim()
  const address = String(body.address || '').trim()
  const town = String(body.town || '').trim()
  const state = String(body.state || '').trim() || 'Kerala'
  const pin = String(body.pin || '').trim()
  const gift = String(body.gift || '').trim()
  const note = String(body.note || '').trim()

  if (name.length < 2) return { error: 'Please enter your full name.' }
  if (!/^[6-9]\d{9}$/.test(phone)) return { error: 'Please enter a valid 10-digit mobile number.' }
  if (address.length < 5) return { error: 'Please enter your house/street delivery address.' }
  if (town.length < 2) return { error: 'Please enter your town or city.' }
  if (!isValidPincode(pin)) return { error: 'Please enter a valid 6-digit PIN code.' }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Please enter a valid email address.' }
  for (const [what, value, max] of [['name', name, 120], ['email address', email, 190], ['address', address, 500], ['town', town, 120], ['state', state, 80], ['gift message', gift, 160], ['note', note, 1000]]) {
    if (value.length > max) return { error: `Please shorten your ${what} (up to ${max} characters).` }
  }
  return { data: { name, phone, email, address, town, state, pin, gift, note } }
}

async function buildAuthoritativeCart(env, db, items, pin, isCod) {
  if (!Array.isArray(items) || items.length === 0) return { error: 'Your snackBox is empty.', status: 400 }
  const skuMap = new Map(db.skus.map((s) => [s.id, s]))
  const snapshot = []
  const metricItems = []
  let subtotal = 0

  // Anything we cannot sell exactly as asked is refused; it is never quietly dropped or reduced.
  const qtyBySku = new Map()
  for (const it of items) {
    const qty = Math.floor(Number(it?.qty) || 0)
    if (typeof it?.sku === 'string' && qty > 0) qtyBySku.set(it.sku, (qtyBySku.get(it.sku) || 0) + qty)
  }
  for (const [id, qty] of qtyBySku) {
    const sku = skuMap.get(id)
    if (!sku || sku.isActive === false) return { error: 'A snack in your snackBox is no longer sold. Please remove it and try again.', status: 400, cartChanged: true }
    if (sku.inStock === false) return { error: `${sku.name} (${sku.weight}) is currently out of stock.`, status: 400, cartChanged: true }
    if (sku.price === null || sku.price === undefined) return { error: `${sku.name} does not have an online price yet.`, status: 400, cartChanged: true }
    if (qty > MAX_QTY) return { error: `You can order up to ${MAX_QTY} packs of ${sku.name} (${sku.weight}) online. For more, message us on WhatsApp.`, status: 400 }
    const unitPrice = Math.round(Number(sku.price))
    subtotal += unitPrice * qty
    metricItems.push({ qty, shipping: sku.shipping })
    snapshot.push({ sku: sku.id, name: sku.name, weight: sku.weight, qty, price: unitPrice, weightGrams: sku.shipping.weightGrams })
  }
  if (snapshot.length === 0 || subtotal <= 0) return { error: 'No valid priced snacks in your snackBox.', status: 400 }

  const settings = db.shippingSettings
  const metrics = calculateParcelMetrics(metricItems, { tareGrams: settings.packagingTareGrams })

  let shippingFee
  let courierCompanyId = null
  let courierName
  let etd = null
  try {
    const sr = await fetchShiprocketRate(env, {
      pickupPostcode: settings.pickupPincode,
      deliveryPostcode: pin,
      weight: metrics.appliedWeightKg,
      cod: isCod,
      length: metrics.dimensions.length,
      breadth: metrics.dimensions.breadth,
      height: metrics.dimensions.height,
      courierMode: settings.courierMode,
    })
    if (!sr.serviceable) return { error: `Courier delivery is not serviceable to PIN ${pin}.`, status: 400 }
    shippingFee = sr.rate
    courierCompanyId = sr.courierCompanyId
    courierName = sr.courierName
    etd = sr.etd
  } catch (err) {
    if (err.code === 'SHIPROCKET_NOT_CONFIGURED') {
      shippingFee = 0
      courierName = 'Standard Courier'
    } else {
      return { error: `We could not check the delivery fee for PIN ${pin} just now. Please try again in a minute. Your snackBox is saved.`, status: 502 }
    }
  }
  if (settings.freeShippingThreshold > 0 && subtotal >= settings.freeShippingThreshold) shippingFee = 0

  return {
    data: {
      snapshot,
      subtotal,
      shippingFee,
      grandTotal: subtotal + shippingFee,
      courierCompanyId,
      courierName,
      etd,
      appliedWeightKg: metrics.appliedWeightKg,
      parcelLengthCm: metrics.dimensions.length,
      parcelBreadthCm: metrics.dimensions.breadth,
      parcelHeightCm: metrics.dimensions.height,
    },
  }
}

export function createLocalApiMiddleware(env) {
  return async (req, res, next) => {
    const pathname = (req.url || '').split('?')[0].replace(/\.php$/, '')
    if (!pathname.startsWith('/api/')) return next()

    try {
      const db = loadDb(env)

      // 1. /api/products
      if (pathname === '/api/products') {
        return sendJson(res, {
          skus: db.skus.filter((s) => s.isActive !== false),
          shippingSettings: {
            pickupPincode: db.shippingSettings.pickupPincode,
            packagingTareGrams: db.shippingSettings.packagingTareGrams,
            freeShippingThreshold: db.shippingSettings.freeShippingThreshold,
            codEnabled: db.shippingSettings.codEnabled,
          },
        }, 200, { 'Cache-Control': 'no-store, no-cache, must-revalidate' })
      }

      // 2. /api/shipping-rate
      if (pathname === '/api/shipping-rate') {
        if (req.method !== 'POST') return sendJson(res, { error: 'Method not allowed' }, 405)
        const body = await readJson(req)
        const pin = String(body.deliveryPostcode || '').trim()
        const items = Array.isArray(body.items) ? body.items : []
        const cod = Boolean(body.cod)

        if (!isValidPincode(pin)) return sendJson(res, { error: 'Enter a valid 6-digit Indian PIN code.' }, 400)
        if (items.length === 0) return sendJson(res, { error: 'Your snackBox is empty.' }, 400)

        const skuMap = new Map(db.skus.map((s) => [s.id, s]))
        const resolved = []
        let subtotal = 0
        for (const it of items) {
          const sku = skuMap.get(it.sku)
          const qty = Math.max(0, Math.min(50, Math.floor(Number(it.qty) || 0)))
          if (!sku || qty === 0) continue
          resolved.push({ qty, shipping: sku.shipping })
          if (sku.price != null) subtotal += sku.price * qty
        }
        if (resolved.length === 0) return sendJson(res, { error: 'No matching snacks found.' }, 400)

        const settings = db.shippingSettings
        const metrics = calculateParcelMetrics(resolved, { tareGrams: settings.packagingTareGrams })
        const allowCod = Boolean(settings.codEnabled && cod)

        try {
          const sr = await fetchShiprocketRate(env, {
            pickupPostcode: settings.pickupPincode,
            deliveryPostcode: pin,
            weight: metrics.appliedWeightKg,
            cod: allowCod,
            length: metrics.dimensions.length,
            breadth: metrics.dimensions.breadth,
            height: metrics.dimensions.height,
            courierMode: settings.courierMode,
          })
          if (!sr.serviceable) return sendJson(res, { serviceable: false, message: `Courier delivery is not available to PIN ${pin}.`, ...metrics })
          const freeApplied = settings.freeShippingThreshold > 0 && subtotal >= settings.freeShippingThreshold
          return sendJson(res, {
            serviceable: true,
            rate: freeApplied ? 0 : sr.rate,
            baseRate: sr.rate,
            freeShippingApplied: freeApplied,
            freeShippingThreshold: settings.freeShippingThreshold,
            courierName: sr.courierName,
            etd: sr.etd,
            estimatedDays: sr.estimatedDays,
            ...metrics,
            codEnabled: settings.codEnabled,
          })
        } catch (err) {
          if (err.code === 'SHIPROCKET_NOT_CONFIGURED') {
            return sendJson(res, { serviceable: null, unconfigured: true, message: 'Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD in .env to fetch live courier rates.', ...metrics, codEnabled: settings.codEnabled }, 503)
          }
          return sendJson(res, { serviceable: null, error: 'Could not fetch live courier rate right now.', detail: err.message, ...metrics }, 502)
        }
      }

      // 3. /api/auth
      if (pathname === '/api/auth') {
        if (req.method === 'GET') {
          const me = getSessionUser(req, db)
          return sendJson(res, { user: publicUser(me), emailCode: true }, 200, me && !isPhoneOnly(me) ? { 'Set-Cookie': knownCookie(me) } : {})
        }
        if (req.method !== 'POST') return sendJson(res, { error: 'Method not allowed' }, 405)

        const body = await readJson(req)
        const action = String(body.action || '')

        if (action === 'logout') {
          const sid = parseCookies(req)[COOKIE_NAME]
          if (sid && db.sessions && db.sessions[sid]) {
            delete db.sessions[sid]
            saveDb(db)
          }
          return sendJson(res, { ok: true, user: null }, 200, { 'Set-Cookie': `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` })
        }

        if (action === 'signup') {
          const email = String(body.email || '').trim().toLowerCase()
          const password = String(body.password || '')
          const fullName = String(body.fullName || '').trim()
          const phone = normalizePhone10(body.phone)
          const address = String(body.address || '').trim()
          const town = String(body.town || '').trim()
          const pin = String(body.pin || '').trim()
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, { error: 'Please enter a valid email address.' }, 400)
          if (password.length < 6) return sendJson(res, { error: 'Password must be at least 6 characters.' }, 400)
          if (fullName.length < 2) return sendJson(res, { error: 'Please enter your name.' }, 400)
          if (pin && !isValidPincode(pin)) return sendJson(res, { error: 'PIN code must be 6 digits.' }, 400)
          if (db.users.some((u) => u.email === email)) return sendJson(res, { error: 'An account with this email already exists.' }, 409)
          const byEmail = body.verifyBy === 'email'
          const key = byEmail ? email : phone
          if (!/^[6-9]\d{9}$/.test(phone) && !(byEmail && !phone)) return sendJson(res, { error: 'Please enter a valid 10-digit WhatsApp mobile number.' }, 400)
          // The number or the email is proven by a code before the account exists, as in server/live/auth.js.
          const otpAccount = byEmail ? null : db.users.find((u) => u.verifiedPhone === phone)
          if (otpAccount && !isPhoneOnly(otpAccount)) return sendJson(res, { error: 'This WhatsApp number already has an account. Please sign in with WhatsApp OTP.' }, 409)
          if (body.otp) {
            const wrong = checkDevOtp(key, body.otp)
            if (wrong) return sendJson(res, { error: wrong.error }, wrong.status)
          } else {
            const slot = reserveOtp(key, req.socket.remoteAddress)
            if (slot.error) return sendJson(res, slot, 429)
            const sent = await sendDevOtp(env, key, byEmail ? email : null)
            if (sent.ok) return sendJson(res, { needsOtp: true, sentTo: byEmail ? email : `+91 ${phone}`, cooldownSeconds: OTP_GAP, expiresInSeconds: 300, ...sent.dev })
            slot.undo()
            if (byEmail) return sendJson(res, { error: 'We could not send the code by email right now. Please choose WhatsApp.' }, 502)
          }
          const user = { id: db.nextUserId++, email, passwordHash: hashPassword(password), role: 'customer', fullName, phone, address, town, pin, createdAt: new Date().toISOString() }
          db.users.push(user)
          if (body.otp) { if (!byEmail) linkPhone(db, user, phone, otpAccount); devOtpStore.delete(key) }
          return sendJson(res, { user: publicUser(user) }, 201, { 'Set-Cookie': [setSessionCookie(db, user.id), knownCookie(user)] })
        }

        if (action === 'login') {
          const email = String(body.email || '').trim().toLowerCase()
          const password = String(body.password || '')
          const fails = (loginFails.get(email) || []).filter((t) => Date.now() - t < 900_000)
          if (fails.length >= 8) return sendJson(res, { error: 'Too many wrong tries. Please wait 15 minutes and try again.' }, 429)
          const user = db.users.find((u) => u.email === email)
          if (!user || !verifyPassword(password, user.passwordHash)) {
            loginFails.set(email, [...fails, Date.now()])
            return sendJson(res, { error: 'Incorrect email or password.' }, 401)
          }
          loginFails.delete(email)
          return sendJson(res, { user: publicUser(user) }, 200, { 'Set-Cookie': [setSessionCookie(db, user.id), knownCookie(user)] })
        }

        if (action === 'send-whatsapp-otp') {
          const phone = normalizePhone10(body.phone)
          if (!/^[6-9]\d{9}$/.test(phone)) return sendJson(res, { error: 'Please enter a valid 10-digit WhatsApp mobile number.' }, 400)
          const slot = reserveOtp(phone, req.socket.remoteAddress)
          if (slot.error) return sendJson(res, slot, 429)

          const waRes = await sendDevOtp(env, phone)
          if (!waRes.ok) { slot.undo(); return sendJson(res, { error: waRes.limitReached ? 'WhatsApp OTP is not available right now. Please sign in with email.' : 'Could not send the OTP on WhatsApp right now. Please try again or sign in with email.' }, 502) }

          const isExistingUser = db.users.some((u) => u.verifiedPhone === phone) || accountsNaming(db, phone).length > 0
          return sendJson(res, { ok: true, phone, isExistingUser, cooldownSeconds: OTP_GAP, expiresInSeconds: 300, ...waRes.dev })
        }

        if (action === 'verify-whatsapp-otp') {
          const phone = normalizePhone10(body.phone)
          const fullName = String(body.fullName || '').trim()
          const wrong = checkDevOtp(phone, body.otp)
          if (wrong) return sendJson(res, { error: wrong.error }, wrong.status)
          const rec = devOtpStore.get(phone)

          let user = db.users.find((u) => u.verifiedPhone === phone)
          if (!user || isPhoneOnly(user)) {
            const named = accountsNaming(db, phone)
            let own = named.find((u) => parseCookies(req).mamacoco_known === knownMark(u))
            if (!own && body.password) {
              own = named.find((u) => verifyPassword(String(body.password), u.passwordHash))
              if (!own) { rec.attempts++; return sendJson(res, { error: 'That password is not right. Try again, or make a new account.' }, 401) }
            }
            if (own) { linkPhone(db, own, phone, user); user = own }
            else if (!user && named.length > 0 && body.newAccount !== true) return sendJson(res, { needsPassword: true })
          }
          devOtpStore.delete(phone)
          if (!user) {
            user = db.users.find((u) => u.email === `wa_${phone}@phone.mamacoco.in`)
            if (user) {
              user.verifiedPhone = phone
              user.passwordHash = hashPassword(crypto.randomBytes(24).toString('hex'))
              for (const [sid, id] of Object.entries(db.sessions || {})) if (id === user.id) delete db.sessions[sid]
            }
          }
          if (!user) {
            user = {
              id: db.nextUserId++,
              email: `wa_${phone}@phone.mamacoco.in`,
              passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
              role: 'customer',
              fullName: fullName.length >= 2 ? fullName : `Mama Coco Customer ${phone.slice(-4)}`,
              phone,
              verifiedPhone: phone,
              address: '',
              town: '',
              pin: '',
              createdAt: new Date().toISOString(),
            }
            db.users.push(user)
          } else if (fullName.length >= 2 && (!user.fullName || user.fullName.startsWith('Mama Coco Customer '))) {
            user.fullName = fullName
          }
          return sendJson(res, { user: publicUser(user) }, 200, { 'Set-Cookie': setSessionCookie(db, user.id) })
        }

        if (action === 'save-address') {
          const user = getSessionUser(req, db)
          if (!user) return sendJson(res, { error: 'Please sign in first.' }, 401)
          const label = String(body.label || 'Home').trim() || 'Home'
          const fullName = String(body.fullName || '').trim()
          const phone = normalizePhone10(body.phone || '')
          const address = String(body.address || '').trim()
          const town = String(body.town || '').trim()
          const state = String(body.state || '').trim() || 'Kerala'
          const pin = String(body.pin || '').trim()
          if (fullName.length < 2) return sendJson(res, { error: 'Enter recipient full name.' }, 400)
          if (!/^[6-9]\d{9}$/.test(phone)) return sendJson(res, { error: 'Enter a valid 10-digit mobile number.' }, 400)
          if (address.length < 5) return sendJson(res, { error: 'Enter house / street address.' }, 400)
          if (town.length < 2) return sendJson(res, { error: 'Enter town or city.' }, 400)
          if (!isValidPincode(pin)) return sendJson(res, { error: 'Enter a valid 6-digit PIN code.' }, 400)

          const list = ensureUserAddresses(user)
          const makeDefault = Boolean(body.isDefault) || list.length === 0
          if (makeDefault) list.forEach((a) => { a.isDefault = false })
          const addrId = body.id ? Number(body.id) : null
          const existing = addrId ? list.find((a) => a.id === addrId) : null
          if (existing) {
            Object.assign(existing, { label, fullName, phone, address, town, state, pin })
            if (makeDefault) existing.isDefault = true
          } else {
            const nextId = list.reduce((m, a) => Math.max(m, a.id), 0) + 1
            list.push({ id: nextId, label, fullName, phone, address, town, state, pin, isDefault: makeDefault })
          }
          syncDefaultAddress(user)
          saveDb(db)
          return sendJson(res, { user: publicUser(user) })
        }

        if (action === 'delete-address') {
          const user = getSessionUser(req, db)
          if (!user) return sendJson(res, { error: 'Please sign in first.' }, 401)
          user.addresses = ensureUserAddresses(user).filter((a) => a.id !== Number(body.id))
          syncDefaultAddress(user)
          saveDb(db)
          return sendJson(res, { user: publicUser(user) })
        }

        if (action === 'set-default-address') {
          const user = getSessionUser(req, db)
          if (!user) return sendJson(res, { error: 'Please sign in first.' }, 401)
          ensureUserAddresses(user).forEach((a) => { a.isDefault = a.id === Number(body.id) })
          syncDefaultAddress(user)
          saveDb(db)
          return sendJson(res, { user: publicUser(user) })
        }

        return sendJson(res, { error: 'Unknown auth action.' }, 400)
      }

      // 4. /api/orders
      if (pathname === '/api/orders') {
        const user = getSessionUser(req, db)
        if (req.method === 'POST') {
          const body = await readJson(req)
          if (body.action !== 'claim-order') return sendJson(res, { error: 'Unknown action.' }, 400)
          if (!user) return sendJson(res, { error: 'Please sign in first.' }, 401)
          const order = db.orders.find((o) => o.orderNumber === body.order)
          if (!order || body.token !== orderReceiptToken(env, order.orderNumber)) return sendJson(res, { error: 'Open the order from your receipt link and try again.' }, 403)
          if (order.userId) return sendJson(res, { error: 'This order is already saved to an account.' }, 409)
          order.userId = user.id
          saveDb(db)
          return sendJson(res, { ok: true })
        }
        if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405)
        const reqUrl = new URL(req.url, 'http://localhost')
        const orderParam = (reqUrl.searchParams.get('order') || '').trim()

        if (orderParam) {
          const order = db.orders.find((o) => o.orderNumber === orderParam)
          if (!order) return sendJson(res, { error: 'Order not found.' }, 404)
          const isAdmin = Boolean(user && user.role === 'admin')
          const tokParam = (reqUrl.searchParams.get('token') || '').trim()
          const expectedTok = orderReceiptToken(env, order.orderNumber)
          const hasValidToken = Boolean(tokParam && tokParam === expectedTok)
          const isOwner = ownsOrder(user, order)
          if (!isAdmin && !isOwner && !hasValidToken) return sendJson(res, { error: 'Please sign in to view this order.' }, 403)

          let tracking = null
          if (reqUrl.searchParams.get('track') && order.awbCode) {
            tracking = await trackShiprocketAwb(env, order.awbCode).catch(() => ({ available: false }))
          }
          return sendJson(res, { order: { ...order, receiptToken: expectedTok }, tracking, canAdmin: isAdmin, canClaim: Boolean(user && !isAdmin && !isOwner && hasValidToken && !order.userId) })
        }

        if (!user) return sendJson(res, { error: 'Please sign in to view your orders.' }, 401)
        const matched = db.orders.filter((o) => ownsOrder(user, o))
        return sendJson(res, { orders: matched.slice().reverse().map((o) => ({ ...o, receiptToken: orderReceiptToken(env, o.orderNumber) })) })
      }

      // 5. /api/checkout
      if (pathname === '/api/checkout') {
        if (req.method !== 'POST') return sendJson(res, { error: 'Method not allowed' }, 405)
        const user = getSessionUser(req, db)
        const body = await readJson(req)
        const action = String(body.action || '')

        const confirmOnce = async (order) => {
          if (order.confirmSentAt || order.whatsappNotifiedAt || order.status === 'cancelled') return
          order.confirmSentAt = new Date().toISOString()
          const waRes = await sendOwnerOrderAlert(env, order).catch(() => ({ ok: false }))
          if (waRes.ok) { order.whatsappMsgId = waRes.messageId || null; order.whatsappNotifiedAt = new Date().toISOString() }
          const orderUrl = buildOrderUrl(env, req, order.orderNumber)
          await sendCustomerOrderWhatsApp(env, order, orderUrl, 'confirmed').catch(() => {})
          await sendCustomerOrderEmail(env, order, orderUrl, 'confirmed').catch(() => {})
          saveDb(db)
        }
        const withToken = (order) => ({ ...order, receiptToken: orderReceiptToken(env, order.orderNumber) })

        if (action === 'create-razorpay-order' || action === 'place-cod-order') {
          const mode = action === 'place-cod-order' ? 'cod' : 'prepaid'
          if (mode === 'cod' && !db.shippingSettings.codEnabled) return sendJson(res, { error: 'Cash on Delivery is currently disabled.' }, 400)
          const validCust = validateCustomerDetails(body)
          if (validCust.error) return sendJson(res, { error: validCust.error }, 400)
          const cust = validCust.data
          const requestId = /^[A-Za-z0-9-]{8,64}$/.test(body.requestId || '') ? body.requestId : null

          const startResponse = (order) => ({
            ok: true,
            orderNumber: order.orderNumber,
            razorpayOrderId: order.razorpayOrderId,
            amountPaise: order.grandTotal * 100,
            currency: 'INR',
            keyId: (env.RAZORPAY_KEY_ID || '').trim(),
            subtotal: order.subtotal,
            shippingFee: order.shippingFee,
            grandTotal: order.grandTotal,
            courierName: order.courierName,
            etd: order.estimatedEtd,
          })
          // True when an earlier tap of the same button already made this order.
          const answerRepeat = () => {
            const old = requestId && db.orders.find((o) => o.requestId === requestId && o.phone === cust.phone && o.paymentMode === mode)
            if (!old) return false
            if (mode === 'cod') sendJson(res, { ok: true, order: withToken(old) })
            else if (old.paymentStatus === 'paid') sendJson(res, { ok: true, alreadyPaid: true, order: withToken(old) })
            else if (old.status === 'pending') sendJson(res, startResponse(old))
            else sendJson(res, { error: 'This order was closed. Please refresh the page and order again.' }, 409)
            return true
          }
          if (answerRepeat()) return undefined

          const cartRes = await buildAuthoritativeCart(env, db, body.items, cust.pin, mode === 'cod')
          if (cartRes.error) return sendJson(res, { error: cartRes.error, cartChanged: cartRes.cartChanged }, cartRes.status || 400)
          const cart = cartRes.data
          if (Number.isFinite(body.expectedTotal) && body.expectedTotal !== cart.grandTotal) {
            return sendJson(res, { error: `The total is now ₹${cart.grandTotal}. Please check it and confirm again.`, cartChanged: true, grandTotal: cart.grandTotal }, 409)
          }

          const orderNumber = newOrderNumber(db)
          let rzpOrderId = null
          if (mode === 'prepaid') {
            try {
              const rzp = await createRazorpayOrder(env, cart.grandTotal * 100, orderNumber, { order_number: orderNumber, customer_name: cust.name, pin: cust.pin })
              rzpOrderId = rzp.order.id
            } catch (err) {
              if (err.code === 'RAZORPAY_NOT_CONFIGURED') return sendJson(res, { unconfigured: true, error: 'Razorpay API keys are not configured yet.' }, 503)
              return sendJson(res, { error: `Online payment could not be started. Nothing was charged. Please try again. (${err.message})` }, 502)
            }
          }
          if (answerRepeat()) return undefined

          const order = {
            id: db.nextOrderId++,
            orderNumber,
            requestId,
            userId: user ? user.id : null,
            customerName: cust.name,
            email: cust.email,
            phone: cust.phone,
            address: cust.address,
            town: cust.town,
            state: cust.state,
            pin: cust.pin,
            giftTag: cust.gift,
            note: cust.note,
            items: cart.snapshot,
            subtotal: cart.subtotal,
            unpricedCount: 0,
            shippingFee: cart.shippingFee,
            courierCompanyId: cart.courierCompanyId,
            courierName: cart.courierName,
            estimatedEtd: cart.etd,
            appliedWeightKg: cart.appliedWeightKg,
            parcelLengthCm: cart.parcelLengthCm,
            parcelBreadthCm: cart.parcelBreadthCm,
            parcelHeightCm: cart.parcelHeightCm,
            paymentMode: mode,
            paymentStatus: mode === 'cod' ? 'cod_confirmed' : 'pending',
            razorpayOrderId: rzpOrderId,
            razorpayPaymentId: null,
            whatsappMsgId: null,
            whatsappNotifiedAt: null,
            shiprocketOrderId: null,
            shiprocketShipmentId: null,
            awbCode: null,
            pickupStatus: null,
            pickupScheduledDate: null,
            labelUrl: null,
            grandTotal: cart.grandTotal,
            status: mode === 'cod' ? 'confirmed' : 'pending',
            createdAt: new Date().toISOString(),
          }
          db.orders.push(order)
          saveDb(db)
          if (mode === 'prepaid') return sendJson(res, startResponse(order))
          sendJson(res, { ok: true, order: withToken(order) }, 201)
          confirmOnce(order).catch(() => {})
          return undefined
        }

        if (action === 'verify-razorpay-payment') {
          const orderNumber = String(body.orderNumber || '').trim()
          const rzpOrderId = String(body.razorpay_order_id || '').trim()
          const rzpPaymentId = String(body.razorpay_payment_id || '').trim()
          const rzpSignature = String(body.razorpay_signature || '').trim()
          if (!rzpOrderId || !rzpPaymentId || !rzpSignature) return sendJson(res, { error: 'Missing verification fields.' }, 400)
          const keySecret = (env.RAZORPAY_KEY_SECRET || '').trim()
          if (!keySecret) return sendJson(res, { error: 'Razorpay secret not configured.' }, 500)
          const expected = Buffer.from(crypto.createHmac('sha256', keySecret).update(`${rzpOrderId}|${rzpPaymentId}`).digest('hex'))
          const given = Buffer.from(rzpSignature)
          if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return sendJson(res, { error: 'Payment signature verification failed.' }, 400)

          // Only the Razorpay order that was paid decides which order is paid.
          const order = db.orders.find((o) => o.razorpayOrderId === rzpOrderId)
          if (!order || (orderNumber && order.orderNumber !== orderNumber)) return sendJson(res, { error: 'Order record not found.' }, 404)
          if (order.paymentStatus !== 'paid') {
            order.paymentStatus = 'paid'
            order.razorpayPaymentId = rzpPaymentId
            if (order.status === 'pending') order.status = 'confirmed'
            saveDb(db)
          }
          sendJson(res, { ok: true, order: withToken(order) })
          confirmOnce(order).catch(() => {})
          return undefined
        }

        return sendJson(res, { error: 'Unknown checkout action.' }, 400)
      }

      // 6. /api/whatsapp-webhook
      if (pathname === '/api/whatsapp-webhook') {
        if (req.method === 'GET') {
          const reqUrl = new URL(req.url, 'http://localhost')
          const mode = reqUrl.searchParams.get('hub.mode') || reqUrl.searchParams.get('hub_mode') || ''
          const token = reqUrl.searchParams.get('hub.verify_token') || reqUrl.searchParams.get('hub_verify_token') || ''
          const challenge = reqUrl.searchParams.get('hub.challenge') || reqUrl.searchParams.get('hub_challenge') || ''
          if (mode === 'subscribe' && token === (env.WHATSAPP_VERIFY_TOKEN || 'mamacoco_wa_verify_2026').trim()) {
            res.statusCode = 200
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            return res.end(challenge)
          }
          res.statusCode = 403
          return res.end('Forbidden')
        }
        if (req.method !== 'POST') return sendJson(res, { error: 'Method not allowed' }, 405)
        const raw = await readRawBody(req)
        const appSecret = (env.WHATSAPP_APP_SECRET || '').trim()
        if (appSecret) {
          const sigHeader = String(req.headers['x-hub-signature-256'] || '')
          const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(raw).digest('hex')
          if (sigHeader !== expected) return sendJson(res, { error: 'Invalid webhook signature.' }, 403)
        }
        const payload = JSON.parse(raw || '{}')
        const ownerDigits = String(env.OWNER_WHATSAPP_NUMBER || '917558888422').replace(/\D/g, '')
        const handled = []
        for (const entry of payload.entry || []) {
          for (const change of entry.changes || []) {
            for (const msg of change?.value?.messages || []) {
              const from = String(msg.from || '').replace(/\D/g, '')
              if (ownerDigits && from && !from.endsWith(ownerDigits.slice(-10))) continue
              let buttonId = ''
              if (msg.type === 'interactive' && msg.interactive?.type === 'button_reply') buttonId = String(msg.interactive.button_reply.id || '')
              else if (msg.type === 'button') buttonId = String(msg.button?.payload || '')
              if (!buttonId.startsWith('READY_PICKUP:')) continue
              const orderNumber = buttonId.slice('READY_PICKUP:'.length).trim()
              const order = db.orders.find((o) => o.orderNumber === orderNumber)
              if (!order || !isPayable(order) || order.status !== 'confirmed') continue
              try {
                const dispatch = await dispatchShiprocketPickup(env, order)
                Object.assign(order, {
                  shiprocketOrderId: dispatch.shiprocketOrderId,
                  shiprocketShipmentId: dispatch.shipmentId,
                  awbCode: dispatch.awbCode,
                  courierName: dispatch.courierName,
                  pickupStatus: dispatch.pickupStatus,
                  pickupScheduledDate: dispatch.pickupScheduledDate,
                  labelUrl: dispatch.labelUrl,
                  status: 'ready_to_pickup',
                })
                saveDb(db)
                await sendOwnerText(env, `Pickup Scheduled!\nOrder: #${orderNumber}\nCourier: ${dispatch.courierName}\nAWB: ${dispatch.awbCode}`).catch(() => {})
                const orderUrl = buildOrderUrl(env, req, orderNumber)
                await sendCustomerOrderWhatsApp(env, order, orderUrl, 'ready_to_pickup').catch(() => {})
                await sendCustomerOrderEmail(env, order, orderUrl, 'ready_to_pickup').catch(() => {})
                handled.push(dispatch)
              } catch (err) {
                handled.push({ orderNumber, error: err.message })
              }
            }
          }
        }
        return sendJson(res, { ok: true, handled })
      }

      // 7. /api/admin
      if (pathname === '/api/admin') {
        const user = getSessionUser(req, db)
        if (!user || user.role !== 'admin') return sendJson(res, { error: 'Admin access required.' }, 403)
        if (req.method === 'GET') {
          const params = new URL(req.url, 'http://localhost').searchParams
          const status = params.get('status') || 'all'
          const q = (params.get('q') || '').trim().toLowerCase()
          const before = Number(params.get('before')) || Infinity
          const found = db.orders.slice().reverse().filter((o) => o.id < before && (status === 'all' || o.status === status)
            && (!q || [o.orderNumber, o.customerName, o.phone, o.pin].some((v) => String(v || '').toLowerCase().includes(q))))
          const orderInfo = {
            orders: found.slice(0, 100),
            hasMoreOrders: found.length > 100,
            orderStats: {
              total: db.orders.length,
              toPack: db.orders.filter((o) => o.status === 'confirmed').length,
              pickups: db.orders.filter((o) => o.status === 'ready_to_pickup' || o.status === 'shipped').length,
              revenue: db.orders.filter((o) => o.status !== 'cancelled' && isPayable(o)).reduce((n, o) => n + Number(o.grandTotal ?? o.subtotal ?? 0), 0),
            },
          }
          if (params.get('view') === 'orders') return sendJson(res, orderInfo)
          return sendJson(res, {
            skus: db.skus,
            ...orderInfo,
            shippingSettings: db.shippingSettings,
            integrations: {
              razorpay: Boolean((env.RAZORPAY_KEY_ID || '').trim() && (env.RAZORPAY_KEY_SECRET || '').trim()),
              shiprocket: Boolean((env.SHIPROCKET_EMAIL || '').trim() && (env.SHIPROCKET_PASSWORD || '').trim()),
              whatsapp: isWhatsAppConfigured(env),
              whatsappSent: (await whatsAppUsage(env)).sent,
              whatsappLimit: (await whatsAppUsage(env)).limit,
              ownerWhatsApp: (env.OWNER_WHATSAPP_NUMBER || '917558888422').trim(),
              email: isEmailConfigured(env),
            },
          })
        }
        if (req.method !== 'POST') return sendJson(res, { error: 'Method not allowed' }, 405)

        const body = await readJson(req)
        const action = String(body.action || '')

        if (action === 'save-skus-bulk') {
          const rows = Array.isArray(body.skus) ? body.skus : []
          const map = new Map(db.skus.map((s) => [s.id, s]))
          let updated = 0
          for (const r of rows) {
            const s = map.get(r.id)
            if (!s) continue
            s.weight = String(r.weight || s.weight).trim()
            s.price = (r.price === '' || r.price === null || r.price === undefined) ? null : Math.max(0, Math.round(Number(r.price)))
            s.inStock = Boolean(r.inStock)
            s.isActive = r.isActive !== false
            s.shipping = {
              weightGrams: Math.max(1, Math.round(Number(r.weightGrams) || 180)),
              length: Math.max(0.5, Number(r.length) || 14),
              breadth: Math.max(0.5, Number(r.breadth) || 10),
              height: Math.max(0.5, Number(r.height) || 6),
            }
            updated++
          }
          saveDb(db)
          return sendJson(res, { ok: true, updated })
        }

        if (action === 'save-sku') {
          const patch = body.sku || {}
          const s = db.skus.find((x) => x.id === patch.id)
          if (!s) return sendJson(res, { error: 'Snack not found.' }, 404)
          s.name = String(patch.name || s.name).trim()
          s.category = String(patch.category || s.category)
          s.weight = String(patch.weight || s.weight).trim()
          s.price = (patch.price === '' || patch.price === null || patch.price === undefined) ? null : Math.max(0, Math.round(Number(patch.price)))
          s.made = String(patch.made || '').trim() || null
          s.line = String(patch.line || '').trim()
          s.note = String(patch.note || '').trim()
          s.veg = Boolean(patch.veg)
          s.egg = Boolean(patch.egg)
          s.inStock = patch.inStock !== false
          s.isActive = patch.isActive !== false
          s.shipping = {
            weightGrams: Math.max(1, Math.round(Number(patch.shipping?.weightGrams) || 180)),
            length: Math.max(0.5, Number(patch.shipping?.length) || 14),
            breadth: Math.max(0.5, Number(patch.shipping?.breadth) || 10),
            height: Math.max(0.5, Number(patch.shipping?.height) || 6),
          }
          saveDb(db)
          return sendJson(res, { ok: true })
        }

        if (action === 'toggle-stock') {
          const id = String(body.id || body.sku || '').trim()
          if (!id) return sendJson(res, { error: 'SKU id required.' }, 400)
          const s = db.skus.find((x) => x.id === id)
          if (!s) return sendJson(res, { error: 'Snack not found.' }, 404)
          s.inStock = Boolean(body.inStock)
          saveDb(db)
          return sendJson(res, { ok: true, id, inStock: s.inStock })
        }

        if (action === 'delete-sku') {
          const id = String(body.id || '').trim()
          if (!db.skus.some((x) => x.id === id)) return sendJson(res, { error: 'Snack not found.' }, 404)
          const left = db.skus.filter((x) => x.id !== id && x.of !== id)
          if (!left.length) return sendJson(res, { error: 'This is the last snack in the shop, so it cannot be deleted.' }, 409)
          const deleted = db.skus.length - left.length
          db.skus = left
          saveDb(db)
          return sendJson(res, { ok: true, deleted })
        }

        const buildReviewLinksForOrder = (ord) => {
          const base = buildSiteOrigin(env, req)
          const seen = new Set()
          const links = []
          for (const it of ord.items || []) {
            const sku = String(it.sku || it.id || '').trim()
            const hit = db.skus.find((s) => s.id === sku)
            const parentId = hit?.of || hit?.id || it.of || sku
            if (!parentId || seen.has(parentId)) continue
            seen.add(parentId)
            links.push({
              productId: parentId,
              name: it.name || hit?.name || parentId,
              url: `${base}/snack/${encodeURIComponent(parentId)}/reviews`,
            })
          }
          return links
        }

        if (action === 'update-order-status') {
          const order = db.orders.find((o) => o.id === Number(body.id))
          if (!order) return sendJson(res, { error: 'Order not found.' }, 404)
          const allowed = ['pending', 'confirmed', 'ready_to_pickup', 'shipped', 'delivered', 'cancelled']
          if (!allowed.includes(body.status)) return sendJson(res, { error: 'Invalid status.' }, 400)
          if (order.status === body.status) return sendJson(res, { ok: true, unchanged: true })
          if (!isPayable(order) && body.status !== 'cancelled') return sendJson(res, { error: 'This order is not paid yet. It moves to Confirmed by itself when the payment arrives.' }, 409)
          if (order.status === 'cancelled' && body.status !== 'confirmed') return sendJson(res, { error: 'This order is cancelled. Set it back to Confirmed first.' }, 409)
          order.status = body.status
          if (order.paymentMode === 'cod') order.paymentStatus = body.status === 'delivered' ? 'paid' : 'cod_confirmed'
          saveDb(db)
          const todo = []
          if (body.status === 'cancelled') {
            if (order.paymentMode === 'prepaid' && order.paymentStatus === 'paid') todo.push('refund the customer in Razorpay')
            if (order.awbCode) todo.push('cancel the pickup in Shiprocket')
          }
          const warning = todo.length ? `Order cancelled. You still need to ${todo.join(' and ')}.` : null
          let reviewWhatsapp = null
          let reviewWaUrl = null
          if (body.status === 'shipped' || body.status === 'delivered') {
            const orderUrl = buildOrderUrl(env, req, order.orderNumber)
            const reviewLinks = body.status === 'delivered' ? buildReviewLinksForOrder(order) : []
            if (body.status === 'delivered') {
              reviewWaUrl = buildDeliveredReviewWaUrl(order, orderUrl, reviewLinks)
            }
            reviewWhatsapp = await sendCustomerOrderWhatsApp(env, order, orderUrl, body.status, reviewLinks).catch(() => null)
            await sendCustomerOrderEmail(env, order, orderUrl, body.status, reviewLinks).catch(() => {})
          }
          return sendJson(res, { ok: true, paymentStatus: order.paymentStatus, warning, reviewWhatsapp, reviewWaUrl })
        }

        if (action === 'send-review-whatsapp') {
          const order = db.orders.find((o) => o.id === Number(body.id))
          if (!order) return sendJson(res, { error: 'Order not found.' }, 404)
          if (order.status !== 'delivered') return sendJson(res, { error: 'Send the review link after the order is delivered.' }, 409)
          const orderUrl = buildOrderUrl(env, req, order.orderNumber)
          const reviewLinks = buildReviewLinksForOrder(order)
          const reviewWaUrl = buildDeliveredReviewWaUrl(order, orderUrl, reviewLinks)
          const wa = await sendCustomerOrderWhatsApp(env, order, orderUrl, 'delivered', reviewLinks).catch((err) => ({ ok: false, error: err.message }))
          return sendJson(res, {
            ok: true,
            sent: Boolean(wa?.ok),
            unconfigured: Boolean(wa?.unconfigured),
            skipped: Boolean(wa?.skipped),
            error: wa?.error || null,
            reviewWaUrl,
            reviewLinks,
          })
        }

        if (action === 'ready-to-pickup') {
          const order = db.orders.find((o) => o.id === Number(body.id))
          if (!order) return sendJson(res, { error: 'Order not found.' }, 404)
          if (!isPayable(order)) return sendJson(res, { error: 'This order is not paid yet, so it cannot be shipped.' }, 409)
          if (!['confirmed', 'ready_to_pickup'].includes(order.status)) return sendJson(res, { error: `This order is ${order.status.replace(/_/g, ' ')}, so a pickup cannot be booked.` }, 409)
          if (bookingNow.has(order.id)) return sendJson(res, { error: 'This order is already being booked. Check again in a moment.' }, 409)
          bookingNow.add(order.id)
          try {
            const dispatch = await dispatchShiprocketPickup(env, order)
            Object.assign(order, {
              shiprocketOrderId: dispatch.shiprocketOrderId,
              shiprocketShipmentId: dispatch.shipmentId,
              awbCode: dispatch.awbCode,
              courierName: dispatch.courierName,
              pickupStatus: dispatch.pickupStatus,
              pickupScheduledDate: dispatch.pickupScheduledDate,
              labelUrl: dispatch.labelUrl,
              status: 'ready_to_pickup',
            })
            saveDb(db)
            await sendOwnerText(env, `Pickup Scheduled!\nOrder: #${order.orderNumber}\nCourier: ${dispatch.courierName}\nAWB: ${dispatch.awbCode}`).catch(() => {})
            const orderUrl = buildOrderUrl(env, req, order.orderNumber)
            await sendCustomerOrderWhatsApp(env, order, orderUrl, 'ready_to_pickup').catch(() => {})
            await sendCustomerOrderEmail(env, order, orderUrl, 'ready_to_pickup').catch(() => {})
            return sendJson(res, dispatch)
          } catch (err) {
            if (err.code === 'SHIPROCKET_NOT_CONFIGURED') return sendJson(res, { unconfigured: true, error: 'Add Shiprocket credentials in .env.' }, 503)
            return sendJson(res, { error: err.message }, 502)
          } finally {
            bookingNow.delete(order.id)
          }
        }

        if (action === 'resend-whatsapp') {
          const order = db.orders.find((o) => o.id === Number(body.id))
          if (!order) return sendJson(res, { error: 'Order not found.' }, 404)
          const wa = await sendOwnerOrderAlert(env, order)
          if (!wa.ok) return sendJson(res, { error: wa.error || 'Could not send WhatsApp alert.' }, wa.unconfigured ? 503 : 502)
          order.whatsappMsgId = wa.messageId || null
          order.whatsappNotifiedAt = new Date().toISOString()
          saveDb(db)
          return sendJson(res, { ok: true, messageId: wa.messageId || null })
        }

        if (action === 'save-shipping-settings') {
          const s = body.settings || {}
          const pin = String(s.pickupPincode || '683550').trim()
          if (!isValidPincode(pin)) return sendJson(res, { error: 'Pickup PIN must be 6 digits.' }, 400)
          db.shippingSettings = {
            pickupPincode: pin,
            packagingTareGrams: Math.max(0, Math.round(Number(s.packagingTareGrams) || 0)),
            freeShippingThreshold: Math.max(0, Math.round(Number(s.freeShippingThreshold) || 0)),
            courierMode: s.courierMode === 'recommended' ? 'recommended' : 'cheapest',
            codEnabled: Boolean(s.codEnabled),
          }
          saveDb(db)
          return sendJson(res, { ok: true })
        }

        return sendJson(res, { error: 'Unknown admin action.' }, 400)
      }

      // Verified buyer snack reviews (/api/reviews)
      if (pathname === '/api/reviews') {
        if (!Array.isArray(db.reviews)) db.reviews = []
        const user = getSessionUser(req, db)
        const resolveParentId = (rawId) => {
          const hit = db.skus.find((s) => s.id === rawId)
          return hit?.of || rawId
        }
        const findVerifiedOrder = (parentId, status = 'delivered') => {
          if (!user) return null
          const skuSet = new Set([parentId, ...db.skus.filter((s) => s.id === parentId || s.of === parentId).map((s) => s.id)])
          for (let i = db.orders.length - 1; i >= 0; i -= 1) {
            const o = db.orders[i]
            if (o.status !== status || !ownsOrder(user, o)) continue
            if ((o.items || []).some((it) => skuSet.has(it.sku || it.id))) return o
          }
          return null
        }

        const buildPayload = (parentId) => {
          const list = db.reviews
            .filter((r) => r.productId === parentId)
            .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
          const reviews = list.map((r) => ({
            id: r.id,
            productId: r.productId,
            authorName: r.authorName,
            rating: r.rating,
            title: r.title || '',
            body: r.body,
            verified: true,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt || r.createdAt,
            isMine: Boolean(user && r.userId === user.id),
          }))
          const count = reviews.length
          const average = count ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10 : 0
          const verifiedOrder = findVerifiedOrder(parentId)
          const existingReview = reviews.find((r) => r.isMine) || null
          return {
            reviews,
            summary: { count, average },
            eligibility: {
              loggedIn: Boolean(user),
              canReview: Boolean(verifiedOrder),
              onTheWay: !verifiedOrder && ['confirmed', 'ready_to_pickup', 'shipped'].some((st) => findVerifiedOrder(parentId, st)),
              hasReviewed: Boolean(existingReview),
              orderNumber: verifiedOrder?.orderNumber || null,
              existingReview,
            },
          }
        }

        if (req.method === 'GET') {
          const reqUrl = new URL(req.url, 'http://localhost')
          const raw = (reqUrl.searchParams.get('product') || '').trim()
          if (!raw) return sendJson(res, { error: 'Product id is required.' }, 400)
          return sendJson(res, buildPayload(resolveParentId(raw)))
        }

        if (req.method === 'POST') {
          if (!user) return sendJson(res, { error: 'Please sign in to write a review.' }, 401)
          const body = await readJson(req)
          const raw = String(body.productId || body.product || '').trim()
          const rating = Math.round(Number(body.rating))
          const title = String(body.title || '').trim().slice(0, 140)
          const text = String(body.body || '').trim()

          if (!raw) return sendJson(res, { error: 'Invalid snack.' }, 400)
          if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
            return sendJson(res, { error: 'Please select a star rating between 1 and 5.' }, 400)
          }
          if (text.length < 5 || text.length > 1000) {
            return sendJson(res, { error: 'Please write a review between 5 and 1000 characters.' }, 400)
          }

          const parentId = resolveParentId(raw)
          const verifiedOrder = findVerifiedOrder(parentId)
          if (!verifiedOrder) {
            return sendJson(res, { error: 'You can review this snack once it has been delivered to you.' }, 403)
          }

          const now = new Date().toISOString()
          const authorName = String(user.fullName || '').trim() || 'Verified Customer'
          const existing = db.reviews.find((r) => r.productId === parentId && r.userId === user.id)
          if (existing) {
            existing.rating = rating
            existing.title = title
            existing.body = text
            existing.authorName = authorName
            existing.orderId = verifiedOrder.id
            existing.orderNumber = verifiedOrder.orderNumber
            existing.updatedAt = now
          } else {
            const nextId = db.reviews.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1
            db.reviews.push({
              id: nextId,
              productId: parentId,
              userId: user.id,
              orderId: verifiedOrder.id,
              orderNumber: verifiedOrder.orderNumber,
              authorName,
              rating,
              title,
              body: text,
              createdAt: now,
              updatedAt: now,
            })
          }
          saveDb(db)
          return sendJson(res, { ok: true, ...buildPayload(parentId) })
        }

        return sendJson(res, { error: 'Method not allowed' }, 405)
      }

      return sendJson(res, { error: 'API route not found' }, 404)
    } catch (err) {
      return sendJson(res, { error: err.message || 'Internal server error' }, 500)
    }
  }
}
