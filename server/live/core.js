// Small helpers shared by the live API.
import crypto from 'node:crypto'
import { promisify } from 'node:util'

export const env = process.env
export const setting = (key, fallback = '') => String(env[key] ?? '').trim() || fallback

/** Thrown to answer the request from anywhere. `after` runs once the customer already has the answer. */
export class Reply extends Error {
  constructor(body, status = 200, after = null) {
    super('reply')
    Object.assign(this, { body, status, after })
  }
}
export const fail = (error, status = 400, extra = {}) => { throw new Reply({ error, ...extra }, status) }

// Everything a browser sends passes through these before it reaches the database.
export const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
export const whole = (v) => { const n = Math.trunc(Number(v)); return Number.isSafeInteger(n) ? n : 0 }
export const decimal = (v, fallback) => { const n = Number(v ?? fallback); return Number.isFinite(n) ? n : fallback }

export const isMobile = (p) => /^[6-9]\d{9}$/.test(p)
export const isEmail = (e) => e.length <= 190 && /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(e)
export function phone10(raw) {
  const d = text(raw).replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) return d.slice(2)
  if (d.length === 11 && d.startsWith('0')) return d.slice(1)
  return d
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')
export const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex')
export const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest())

const scrypt = promisify(crypto.scrypt)
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`
}
export async function checkPassword(password, stored) {
  const [salt, key] = String(stored || '').split(':')
  if (!salt || !key) return false
  const given = await scrypt(password, salt, 64)
  const saved = Buffer.from(key, 'hex')
  return saved.length === given.length && crypto.timingSafeEqual(saved, given)
}

/**
 * The visitor's address. The app sits behind Hostinger's own web server, which adds the real address
 * at the end of X-Forwarded-For; anything a visitor writes there themselves stays in front and is not used.
 */
const isInside = (ip) => !ip || /^(::1$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd]|fe80)/i.test(ip)
export function clientIp(req) {
  const chain = [...String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean), req.socket.remoteAddress]
    .map((ip) => String(ip || '').replace(/^::ffff:/i, '')) // IPv4 written as IPv6
  while (chain.length > 1 && isInside(chain.at(-1))) chain.pop()
  return chain.at(-1) || ''
}

export function isHttps(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
  if (proto) return proto === 'https'
  return setting('SITE_URL') === `https://${req.headers.host}`
}

export const siteUrl = () => setting('SITE_URL', 'https://mamacoco-foods.com').replace(/\/+$/, '')
