// Accounts: email sign-in, WhatsApp OTP sign-in, saved addresses. Sign-ins last a year.
import crypto from 'node:crypto'
import { Reply, checkPassword, clientIp, env, fail, hashPassword, isEmail, isHttps, isMobile, phone10, same, setting, sha256, text, whole } from './core.js'
import { all, isDuplicate, one, run, withLock } from './db.js'
import { sendWhatsAppLoginOtp } from '../whatsapp.js'

const COOKIE = 'mamacoco_auth'
const YEAR = 365 * 86_400
const PHONE_ONLY = '@phone.mamacoco.in' // stands in for the email of accounts made by OTP; never written to
const MAX_LOGIN_FAILS = 8
const OTP_GAP = 60 // seconds between two OTPs to one number
const OTP_PER_HOUR = 3 // per number
const OTP_PER_DAY = 6 // per number
const OTP_PER_HOUR_IP = 20 // per connection; mobile networks share one between many people

function cookieToken(req) {
  const hit = String(req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE}=`))
  return hit ? hit.slice(COOKIE.length + 1) : ''
}
const setCookie = (req, res, value, maxAge) => res.append('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`)

async function signIn(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex')
  await run('DELETE FROM user_sessions WHERE user_id = ? AND expires_at < UTC_TIMESTAMP()', [userId])
  await run('INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 365 DAY))', [sha256(token), userId])
  setCookie(req, res, token, YEAR)
}

export async function currentUser(req) {
  const token = cookieToken(req)
  if (!token) return null
  return one('SELECT u.* FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() LIMIT 1', [sha256(token)])
}

export async function requireAdmin(req) {
  const user = await currentUser(req)
  if (user?.role !== 'admin') fail('Admin access required.', 403)
  return user
}

async function publicUser(id) {
  const u = await one('SELECT * FROM users WHERE id = ?', [id])
  const find = () => all('SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', [id])
  let rows = await find()
  if (rows.length === 0 && u.town && /^[1-9]\d{5}$/.test(u.pin)) {
    await run("INSERT INTO user_addresses (user_id, label, full_name, phone, address, town, state, pin, is_default) VALUES (?, 'Home', ?, ?, ?, ?, 'Kerala', ?, 1)",
      [id, u.full_name || 'Customer', u.phone, u.address || u.town, u.town, u.pin])
    rows = await find()
  }
  return {
    id: u.id,
    email: u.email.endsWith(PHONE_ONLY) ? '' : u.email,
    role: u.role,
    fullName: u.full_name,
    phone: u.phone,
    address: u.address || '',
    town: u.town,
    pin: u.pin,
    addresses: rows.map((a) => ({ id: a.id, label: a.label, fullName: a.full_name, phone: a.phone, address: a.address, town: a.town, state: a.state || 'Kerala', pin: a.pin, isDefault: Boolean(a.is_default) })),
  }
}

async function copyDefaultAddress(userId) {
  const a = await one('SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC LIMIT 1', [userId])
  if (!a) return
  if (!a.is_default) await run('UPDATE user_addresses SET is_default = 1 WHERE id = ?', [a.id])
  await run('UPDATE users SET full_name = ?, phone = ?, address = ?, town = ?, pin = ? WHERE id = ?', [a.full_name, a.phone, a.address, a.town, a.pin, userId])
}

/**
 * Counts this OTP request, or answers with the wait. Counted before sending and under a lock,
 * so many requests sent together cannot slip past. Returns the rows to remove if sending fails.
 */
function reserveOtp(phone, ip) {
  const keys = [sha256(`otp-phone|${phone}`), sha256(`otp-ip|${ip}`)]
  return withLock('mamacoco_otp', 10, () => fail('Please try again in a moment.', 503), async (conn) => {
    const count = (key) => one(
      `SELECT COUNT(*) AS day_count, COALESCE(SUM(created_at > NOW() - INTERVAL 1 HOUR), 0) AS hour_count, TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS elapsed
       FROM login_attempts WHERE attempt_key = ? AND created_at > NOW() - INTERVAL 1 DAY`, [key], conn)
    const mine = await count(keys[0])
    const theirs = await count(keys[1])
    const wait = mine.elapsed === null ? 0 : OTP_GAP - Number(mine.elapsed)
    if (wait > 0) fail(`Please wait ${wait}s before requesting another OTP.`, 429, { retryAfter: wait })
    if (Number(mine.day_count) >= OTP_PER_DAY) fail('OTP limit for today reached for this number. Please try again tomorrow or sign in with email.', 429)
    if (Number(mine.hour_count) >= OTP_PER_HOUR || Number(theirs.hour_count) >= OTP_PER_HOUR_IP) fail('Too many OTP requests. Please try again in an hour or sign in with email.', 429)

    await run('DELETE FROM login_attempts WHERE created_at < (NOW() - INTERVAL 1 DAY)', [], conn)
    const ids = []
    for (const key of keys) ids.push((await run('INSERT INTO login_attempts (attempt_key) VALUES (?)', [key], conn)).insertId)
    return ids
  })
}

/**
 * The account for a number just proven by OTP. A number someone merely typed into a profile never matches,
 * so nobody can plant their account on another person's number.
 */
async function userForVerifiedPhone(phone, fullName) {
  const find = () => one('SELECT * FROM users WHERE verified_phone = ? LIMIT 1', [phone])
  const known = await find()
  if (known) return known

  const placeholder = `wa_${phone}${PHONE_ONLY}`
  const randomHash = await hashPassword(crypto.randomBytes(24).toString('hex'))
  const old = await one("SELECT * FROM users WHERE email = ? OR (role = 'admin' AND RIGHT(phone, 10) = ?) ORDER BY role = 'admin' DESC LIMIT 1", [placeholder, phone])
  if (old) {
    await run('UPDATE users SET verified_phone = ? WHERE id = ?', [phone, old.id])
    if (old.role !== 'admin') {
      // Made by someone who had not proven the number: shut out whoever set its password.
      await run('UPDATE users SET password_hash = ? WHERE id = ?', [randomHash, old.id])
      await run('DELETE FROM user_sessions WHERE user_id = ?', [old.id])
    }
  } else {
    const name = fullName.length >= 2 ? fullName.slice(0, 120) : `Mama Coco Customer ${phone.slice(-4)}`
    try {
      await run("INSERT INTO users (email, password_hash, role, full_name, phone, verified_phone, address, town, pin) VALUES (?, ?, 'customer', ?, ?, ?, '', '', '')", [placeholder, randomHash, name, phone, phone])
    } catch (err) {
      if (!isDuplicate(err)) throw err // the same sign-in arrived twice
    }
  }
  return find()
}

const actions = {
  async logout({ req, res }) {
    const token = cookieToken(req)
    if (token) await run('DELETE FROM user_sessions WHERE token_hash = ?', [sha256(token)])
    setCookie(req, res, '', 0)
    return { ok: true, user: null }
  },

  async signup({ req, res, body }) {
    const email = text(body.email).toLowerCase()
    const password = String(body.password ?? '')
    const [fullName, phone, town, pin, address] = ['fullName', 'phone', 'town', 'pin', 'address'].map((k) => text(body[k]))
    if (!isEmail(email)) fail('Please enter a valid email address.')
    if (password.length < 6) fail('Password must be at least 6 characters.')
    if (password.length > 200) fail('One of these details is too long. Please shorten it.')
    if (fullName.length < 2) fail('Please enter your name.')
    if (pin && !/^[1-9]\d{5}$/.test(pin)) fail('PIN code must be 6 digits.')
    if (await one('SELECT id FROM users WHERE email = ?', [email])) fail('An account with this email already exists.', 409)

    const isAdmin = email === setting('ADMIN_EMAIL').toLowerCase()
    if (isAdmin) {
      const secret = setting('ADMIN_PASSWORD')
      // The example passwords are public, so they never open the admin account.
      if (!secret || /^(admin123$|change_me|put_|replace_)/i.test(secret) || !same(secret, password)) fail('This email is reserved. Create it with the ADMIN_PASSWORD set on the server.', 403)
    }
    if (fullName.length > 120 || phone.length > 30 || town.length > 120 || address.length > 500) fail('One of these details is too long. Please shorten it.')

    let id
    try {
      id = (await run('INSERT INTO users (email, password_hash, role, full_name, phone, address, town, pin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [email, await hashPassword(password), isAdmin ? 'admin' : 'customer', fullName, phone, address, town, pin])).insertId
    } catch (err) {
      if (isDuplicate(err)) fail('An account with this email already exists.', 409)
      throw err
    }
    await signIn(req, res, id)
    throw new Reply({ user: await publicUser(id) }, 201)
  },

  async login({ req, res, body }) {
    const email = text(body.email).toLowerCase()
    const key = sha256(`${email}|${clientIp(req)}`) // 8 wrong tries per email and connection, then a 15 minute wait
    const fails = await one('SELECT COUNT(*) AS n FROM login_attempts WHERE attempt_key = ? AND created_at > (NOW() - INTERVAL 15 MINUTE)', [key])
    if (fails.n >= MAX_LOGIN_FAILS) fail('Too many wrong tries. Please wait 15 minutes and try again.', 429)
    const user = await one('SELECT * FROM users WHERE email = ?', [email])
    if (!user || !await checkPassword(String(body.password ?? '').slice(0, 200), user.password_hash)) {
      await run('INSERT INTO login_attempts (attempt_key) VALUES (?)', [key])
      fail('Incorrect email or password.', 401)
    }
    await run('DELETE FROM login_attempts WHERE attempt_key = ?', [key])
    await signIn(req, res, user.id)
    return { user: await publicUser(user.id) }
  },

  async 'send-whatsapp-otp'({ req, body }) {
    const phone = phone10(body.phone)
    if (!isMobile(phone)) fail('Please enter a valid 10-digit WhatsApp mobile number.')
    await run('DELETE FROM whatsapp_otps WHERE created_at < (NOW() - INTERVAL 1 DAY)')
    const reserved = await reserveOtp(phone, clientIp(req))

    const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
    const sent = await sendWhatsAppLoginOtp(env, phone, otp)
    if (!sent.ok) {
      await run('DELETE FROM login_attempts WHERE id IN (?, ?)', reserved)
      if (sent.unconfigured) fail('WhatsApp OTP is not configured yet. Please sign in with Email & Password.', 503, { unconfigured: true })
      console.error('Mama Coco OTP:', sent.error)
      fail(sent.limitReached ? 'WhatsApp OTP is not available right now. Please sign in with email.' : 'Could not send the OTP on WhatsApp right now. Please try again or sign in with email.', 502, { unconfigured: false })
    }
    await run('INSERT INTO whatsapp_otps (phone, otp_hash, attempts, expires_at) VALUES (?, ?, 0, DATE_ADD(NOW(), INTERVAL 5 MINUTE))', [phone, await hashPassword(otp)])
    const known = await one('SELECT id FROM users WHERE verified_phone = ? LIMIT 1', [phone])
    return { ok: true, phone, isExistingUser: Boolean(known), cooldownSeconds: OTP_GAP, expiresInSeconds: 300 }
  },

  async 'verify-whatsapp-otp'({ req, res, body }) {
    const phone = phone10(body.phone)
    const otp = text(body.otp).replace(/\D/g, '')
    const fullName = text(body.fullName).slice(0, 120)
    if (!isMobile(phone) || otp.length !== 6) fail('Enter a valid 10-digit mobile number and 6-digit OTP.')
    const record = await one('SELECT * FROM whatsapp_otps WHERE phone = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1', [phone])
    if (!record) fail('OTP expired or not found. Please request a new OTP.')
    // Count the try before checking it, so guesses sent together still stop at 5.
    const counted = await run('UPDATE whatsapp_otps SET attempts = attempts + 1 WHERE id = ? AND attempts < 5', [record.id])
    if (counted.affectedRows !== 1) fail('Too many incorrect attempts. Please request a new OTP.', 429)
    if (!await checkPassword(otp, record.otp_hash)) fail('Incorrect OTP. Please check WhatsApp and try again.', 401)
    await run('DELETE FROM whatsapp_otps WHERE phone = ?', [phone])

    const user = await userForVerifiedPhone(phone, fullName)
    if (fullName.length >= 2 && (!user.full_name || user.full_name.startsWith('Mama Coco Customer '))) await run('UPDATE users SET full_name = ? WHERE id = ?', [fullName, user.id])
    await signIn(req, res, user.id)
    return { user: await publicUser(user.id) }
  },

  async 'save-address'({ me, body }) {
    const a = { label: text(body.label) || 'Home', fullName: text(body.fullName), phone: phone10(body.phone), address: text(body.address), town: text(body.town), state: text(body.state) || 'Kerala', pin: text(body.pin) }
    if (a.fullName.length < 2) fail('Enter recipient full name.')
    if (!isMobile(a.phone)) fail('Enter a valid 10-digit mobile number.')
    if (a.address.length < 5) fail('Enter house / street address.')
    if (a.fullName.length > 120 || a.address.length > 500 || a.town.length > 120 || a.state.length > 80 || a.label.length > 40) fail('One of these details is too long. Please shorten it.')
    if (a.town.length < 2) fail('Enter town or city.')
    if (!/^[1-9]\d{5}$/.test(a.pin)) fail('Enter a valid 6-digit PIN code.')

    const { n } = await one('SELECT COUNT(*) AS n FROM user_addresses WHERE user_id = ?', [me.id])
    const isDefault = n === 0 || Boolean(body.isDefault) ? 1 : 0
    if (isDefault) await run('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?', [me.id])
    const values = [a.label, a.fullName, a.phone, a.address, a.town, a.state, a.pin, isDefault]
    if (whole(body.id)) await run('UPDATE user_addresses SET label=?, full_name=?, phone=?, address=?, town=?, state=?, pin=?, is_default=IF(?=1,1,is_default) WHERE id=? AND user_id=?', [...values, whole(body.id), me.id])
    else await run('INSERT INTO user_addresses (label, full_name, phone, address, town, state, pin, is_default, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [...values, me.id])
  },

  'delete-address': ({ me, body }) => run('DELETE FROM user_addresses WHERE id = ? AND user_id = ?', [whole(body.id), me.id]),

  'set-default-address': ({ me, body }) => run('UPDATE user_addresses SET is_default = (id = ?) WHERE user_id = ?', [whole(body.id), me.id]),
}
const ADDRESS_ACTIONS = ['save-address', 'delete-address', 'set-default-address']

export async function auth({ req, res, body }) {
  if (req.method === 'GET') {
    const me = await currentUser(req)
    return { user: me ? await publicUser(me.id) : null }
  }
  if (req.method !== 'POST') fail('Method not allowed', 405)
  const action = text(body.action)
  if (!Object.hasOwn(actions, action)) fail('Unknown action.')
  if (!ADDRESS_ACTIONS.includes(action)) return actions[action]({ req, res, body })

  const me = await currentUser(req)
  if (!me) fail('Please sign in first.', 401)
  await actions[action]({ me, body })
  await copyDefaultAddress(me.id)
  return { user: await publicUser(me.id) }
}
