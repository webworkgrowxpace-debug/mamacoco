// MySQL for the live site. The tables are made on the first start, so nothing has to be imported by hand.
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import mysql from 'mysql2'
import { setting, whole } from './core.js'

const file = (name) => readFileSync(new URL(`../../database/${name}`, import.meta.url), 'utf8')

function options() {
  let o = { host: setting('DB_HOST', 'localhost'), port: whole(setting('DB_PORT')) || 3306, user: setting('DB_USER'), password: setting('DB_PASS'), database: setting('DB_NAME') }
  if (setting('DATABASE_URL')) { // set by Hostinger's "Connect a database"
    const u = new URL(setting('DATABASE_URL'))
    o = { host: u.hostname, port: Number(u.port) || 3306, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: decodeURIComponent(u.pathname.slice(1)) }
  }
  if (!o.database || !o.user) throw new Error('The database is not connected. Set DATABASE_URL, or DB_NAME, DB_USER and DB_PASS.')
  if (o.host === 'localhost') o.host = '127.0.0.1' // Node may try IPv6 first, which MySQL refuses
  return { ...o, charset: 'utf8mb4', dateStrings: true, decimalNumbers: true, jsonStrings: true }
}

/** Also signs receipt links when Razorpay is not set up yet. */
export const databasePassword = () => { try { return options().password } catch { return '' } }

// In a rush MySQL can briefly refuse new connections; wait a moment instead of failing the order.
async function patient(work) {
  for (let attempt = 1; ; attempt++) {
    try { return await work() } catch (err) {
      if (attempt >= 6 || ![1040, 1203, 1226].includes(err.errno)) throw err
      await sleep(200 + Math.random() * 500)
    }
  }
}

let pool = null
let opening = null

async function open() {
  const p = mysql.createPool({ ...options(), connectionLimit: whole(setting('DB_POOL_SIZE')) || 10, maxIdle: 3, idleTimeout: 30_000, connectTimeout: 8000 })
  p.on('connection', (c) => c.query("SET time_zone = '+05:30'"))
  const ready = p.promise()
  try {
    await prepareTables(ready)
  } catch (err) {
    p.end(() => {})
    throw err
  }
  pool = ready
  return pool
}

async function prepareTables(p) {
  const filled = async () => {
    try {
      const [[row]] = await p.query('SELECT COUNT(*) AS n FROM products')
      return row.n > 0
    } catch (err) {
      if (err.code === 'ER_NO_SUCH_TABLE') return false
      throw err
    }
  }
  if (await patient(filled)) return
  const setup = await mysql.createConnection({ ...options(), multipleStatements: true }).promise()
  try {
    await setup.query("SELECT GET_LOCK('mamacoco_setup', 30)")
    if (await filled()) return
    await setup.query(file('schema.sql'))
    await setup.query(file('seed.sql'))
    await setup.query('UPDATE shipping_settings SET pickup_pincode = ?, packaging_tare_grams = ?, free_shipping_threshold = ? WHERE id = 1', [
      setting('PICKUP_PINCODE', '683550'), whole(setting('PACKAGING_TARE_GRAMS', '60')), whole(setting('FREE_SHIPPING_THRESHOLD', '0')),
    ])
    console.log('Mama Coco: database tables and products created.')
  } finally {
    await setup.end()
  }
}

export async function db() {
  if (pool) return pool
  opening ??= open().finally(() => { opening = null })
  return opening
}

/** Runs one statement. `on` is the connection holding a lock, when there is one. */
export async function run(sql, args = [], on = null) {
  const target = on || await db()
  const [result] = await patient(() => target.execute(sql, args.map((v) => (v === undefined ? null : v))))
  return result
}
export const all = run
export const one = async (sql, args, on) => (await run(sql, args, on))[0] || null
export const isDuplicate = (err) => err?.errno === 1062

/** Only one request at a time runs `work`, also across restarts and copies of the app. */
export async function withLock(name, seconds, onBusy, work) {
  const p = await db()
  const conn = await patient(() => p.getConnection())
  try {
    const got = await one('SELECT GET_LOCK(?, ?) AS ok', [name, seconds], conn)
    if (got.ok !== 1) return onBusy()
    try {
      return await work(conn)
    } finally {
      await one('SELECT RELEASE_LOCK(?) AS ok', [name], conn).catch(() => conn.destroy())
    }
  } finally {
    conn.release()
  }
}

export async function loadSkus(includeInactive = false) {
  const rows = await all(`SELECT * FROM products ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY sort_order ASC, sku ASC`)
  return rows.map((r) => ({
    id: r.sku,
    of: r.parent_id || null,
    name: r.name,
    category: r.category,
    weight: r.weight_label,
    price: r.price,
    made: r.made || null,
    line: r.line,
    note: r.note,
    veg: Boolean(r.veg),
    egg: Boolean(r.egg),
    inStock: Boolean(r.in_stock),
    isActive: Boolean(r.is_active),
    imageUrl: r.image_url || null,
    sortOrder: r.sort_order,
    shipping: shippingOf(r),
  }))
}
export const shippingOf = (r) => ({ weightGrams: r.weight_grams, length: Number(r.length_cm), breadth: Number(r.breadth_cm), height: Number(r.height_cm) })

export async function shippingSettings() {
  const r = await one('SELECT * FROM shipping_settings WHERE id = 1')
  return {
    pickupPincode: r?.pickup_pincode || setting('PICKUP_PINCODE', '683550'),
    packagingTareGrams: r ? r.packaging_tare_grams : whole(setting('PACKAGING_TARE_GRAMS', '60')),
    freeShippingThreshold: r ? r.free_shipping_threshold : whole(setting('FREE_SHIPPING_THRESHOLD', '0')),
    courierMode: r?.courier_mode || 'cheapest',
    codEnabled: r ? Boolean(r.cod_enabled) : true,
  }
}
