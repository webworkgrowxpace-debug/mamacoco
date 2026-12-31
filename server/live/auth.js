// Accounts: email sign-in, WhatsApp OTP sign-in, saved addresses. Sign-ins last a year.
import crypto from 'node:crypto'
import { Reply, checkPassword, clientIp, env, fail, hashPassword, hmac, isEmail, isHttps, isMobile, phone10, same, setting, sha256, text, whole } from './core.js'
import { all, db, isDuplicate, one, run, withLock } from './db.js'
import { isEmailConfigured, sendSignupCodeEmail } from '../mailer.js'
import { sendWhatsAppLoginOtp } from '../whatsapp.js'

const COOKIE = 'mamacoco_auth'
const KNOWN = 'mamacoco_known' // marks a browser that has used an account's password
const YEAR = 365 * 86_400
const PHONE_ONLY = '@phone.mamacoco.in' // stands in for the email of accounts made by OTP; never written to
const MAX_LOGIN_FAILS = 8
const OTP_GAP = 60 // seconds between two OTPs to one number
const OTP_PER_HOUR = 3 // per number
const OTP_PER_DAY = 6 // per number
const OTP_PER_HOUR_IP = 20 // per connection; mobile networks share one between many people

function cookieToken(req, name = COOKIE) {
  const hit = String(req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name}=`))
  return hit ? hit.slice(name.length + 1) : ''
}
const setCookie = (req, res, value, maxAge, name = COOKIE) => res.append('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`)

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
function reserveOtp(to, ip) {
  const keys = [sha256(`otp-phone|${to}`), sha256(`otp-ip|${ip}`)]
  return withLock('mamacoco_otp', 10, () => fail('Please try again in a moment.', 503), async (conn) => {
    const count = (key) => one(
      `SELECT COUNT(*) AS day_count, COALESCE(SUM(created_at > NOW() - INTERVAL 1 HOUR), 0) AS hour_count, TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS elapsed
       FROM login_attempts WHERE attempt_key = ? AND created_at > NOW() - INTERVAL 1 DAY`, [key], conn)
    const mine = await count(keys[0])
    const theirs = await count(keys[1])
    const wait = mine.elapsed === null ? 0 : OTP_GAP - Number(mine.elapsed)
    if (wait > 0) fail(`Please wait ${wait}s before requesting another OTP.`, 429, { retryAfter: wait })
    if (Number(mine.day_count) >= OTP_PER_DAY) fail('OTP limit for today reached. Please try again tomorrow or sign in with email.', 429)
    if (Number(mine.hour_count) >= OTP_PER_HOUR || Number(theirs.hour_count) >= OTP_PER_HOUR_IP) fail('Too many OTP requests. Please try again in an hour or sign in with email.', 429)

    await run('DELETE FROM login_attempts WHERE created_at < (NOW() - INTERVAL 1 DAY)', [], conn)
    const ids = []
    for (const key of keys) ids.push((await run('INSERT INTO login_attempts (attempt_key) VALUES (?)', [key], conn)).insertId)
    return ids
  })
}

const isPhoneOnly = (user) => user.email.endsWith(PHONE_ONLY)

// This browser once signed in to this account with its password. The mark stops working if the password changes.
const knownMark = (user) => `${user.id}.${hmac(user.password_hash, `known:${user.id}`)}`
const isKnownHere = (req, user) => same(knownMark(user), cookieToken(req, KNOWN))
function rememberBrowser(req, res, user) {
  if (!isPhoneOnly(user) && !isKnownHere(req, user)) setCookie(req, res, knownMark(user), YEAR, KNOWN)
}

/** Email accounts that wrote this number but have not proven it by OTP. */
const accountsNaming = (phone) => all(
  `SELECT * FROM users WHERE verified_phone IS NULL AND email NOT LIKE ? AND RIGHT(REPLACE(REPLACE(phone, ' ', ''), '-', ''), 10) = ? ORDER BY id DESC LIMIT 5`,
  [`%${PHONE_ONLY}`, phone])

/** Gives a proven number to an email account, and moves over what the number's own OTP account had. */
async function linkPhone(user, phone, otpAccount) {
  const conn = await (await db()).getConnection()
  try {
    await conn.beginTransaction()
    if (otpAccount) {
      await run('UPDATE orders SET user_id = ? WHERE user_id = ?', [user.id, otpAccount.id], conn)
      const has = await one('SELECT COUNT(*) AS n FROM user_addresses WHERE user_id = ?', [user.id], conn)
      await run('UPDATE user_addresses SET user_id = ?, is_default = IF(?, 0, is_default) WHERE user_id = ?', [user.id, Number(has.n) > 0 ? 1 : 0, otpAccount.id], conn)
      await run('UPDATE IGNORE product_reviews SET user_id = ? WHERE user_id = ?', [user.id, otpAccount.id], conn)
      await run('DELETE FROM users WHERE id = ?', [otpAccount.id], conn)
    }
    await run('UPDATE users SET verified_phone = ? WHERE id = ?', [phone, user.id], conn)
    await conn.commit()
  } catch (err) {
    await conn.rollback().catch(() => {})
    throw err
  } finally {
    conn.release()
  }
}

/**
 * The account for a number just proven by OTP, or null when the email account's password is needed first.
 * Someone may type another person's number into a profile, so a typed number alone never opens an account:
 * this browser must have signed in to it before, or its password is asked once.
 */
async function userForVerifiedPhone(req, phone, { fullName, password, newAccount }) {
  const find = () => one('SELECT * FROM users WHERE verified_phone = ? LIMIT 1', [phone])
  const known = await find()
  if (known && !isPhoneOnly(known)) return known

  const named = await accountsNaming(phone)
  let own = named.find((user) => isKnownHere(req, user))
  if (!own && password) {
    for (const user of named) if (!own && await checkPassword(password, user.password_hash)) own = user
    if (!own) fail('That password is not right. Try again, or make a new account.', 401)
  }
  if (own) {
    await linkPhone(own, phone, known)
    return find()
  }
  if (known) return known
  if (named.length > 0 && !newAccount) return null

  const placeholder = `wa_${phone}${PHONE_ONLY}`
  const randomHash = await hashPassword(crypto.randomBytes(24).toString('hex'))
  const old = await one('SELECT * FROM users WHERE email = ?', [placeholder])
  if (old) {
    // Made by someone who had not proven the number: shut out whoever set its password.
    await run('UPDATE users SET verified_phone = ?, password_hash = ? WHERE id = ?', [phone, randomHash, old.id])
    await run('DELETE FROM user_sessions WHERE user_id = ?', [old.id])
  } else {
    const name = fullName.length >= 2 ? fullName : `Mama Coco Customer ${phone.slice(-4)}`
    try {
      await run("INSERT INTO users (email, password_hash, role, full_name, phone, verified_phone, address, town, pin) VALUES (?, ?, 'customer', ?, ?, ?, '', '', '')", [placeholder, randomHash, name, phone, phone])
    } catch (err) {
      if (!isDuplicate(err)) throw err // the same sign-in arrived twice
    }
  }
  return find()
}

// Codes sent by email are kept under a short fingerprint of the address, which can never equal a phone number.
const emailKey = (email) => `e${sha256(email).slice(0, 14)}`

/** Sends a fresh code by WhatsApp, or to an email address if one is given. The caller decides what a failed send means. */
async function sendOtp(req, key, email = null) {
  await run('DELETE FROM whatsapp_otps WHERE created_at < (NOW() - INTERVAL 1 DAY)')
  const reserved = await reserveOtp(key, clientIp(req))
  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
  const sent = email ? await sendSignupCodeEmail(env, email, otp) : await sendWhatsAppLoginOtp(env, key, otp)
  if (sent.ok) {
    await run('INSERT INTO whatsapp_otps (phone, otp_hash, attempts, expires_at) VALUES (?, ?, 0, DATE_ADD(NOW(), INTERVAL 5 MINUTE))', [key, await hashPassword(otp)])
  } else {
    await run('DELETE FROM login_attempts WHERE id IN (?, ?)', reserved)
    if (!sent.unconfigured) console.error('Mama Coco OTP:', sent.error)
  }
  return sent
}

/** Answers with the reason if the code is wrong. The caller removes the code once it has done its job. */
async function checkOtp(key, code) {
  const otp = text(code).replace(/\D/g, '')
  if (otp.length !== 6) fail('Enter the 6-digit code.')
  const record = await one('SELECT * FROM whatsapp_otps WHERE phone = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1', [key])
  if (!record) fail('OTP expired or not found. Please request a new OTP.')
  // Count the try before checking it, so guesses sent together still stop at 5.
  const counted = await run('UPDATE whatsapp_otps SET attempts = attempts + 1 WHERE id = ? AND attempts < 5', [record.id])
  if (counted.affectedRows !== 1) fail('Too many incorrect attempts. Please request a new OTP.', 429)
  if (!await checkPassword(otp, record.otp_hash)) fail('Incorrect code. Please check the latest message and try again.', 401)
}

const isAdminEmail = (email) => Boolean(email) && email === setting('ADMIN_EMAIL').toLowerCase()

/** The first sign-in with ADMIN_EMAIL and ADMIN_PASSWORD makes the admin account. After that its own password counts. */
async function firstAdmin(email, password) {
  const secret = setting('ADMIN_PASSWORD')
  // The example passwords are public, so they never open the admin account.
  if (!isAdminEmail(email) || secret.length < 6 || /^(admin123$|change_me|put_|replace_)/i.test(secret) || !same(secret, password)) return null
  try {
    await run("INSERT INTO users (email, password_hash, role, full_name, phone, address, town, pin) VALUES (?, ?, 'admin', 'Mama Coco Admin', '', '', '', '')", [email, await hashPassword(secret)])
  } catch (err) {
    if (!isDuplicate(err)) throw err
  }
  return one('SELECT * FROM users WHERE email = ?', [email])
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
    const [fullName, town, pin, address] = ['fullName', 'town', 'pin', 'address'].map((k) => text(body[k]))
    const phone = phone10(body.phone)
    const byEmail = body.verifyBy === 'email' // the customer picks where the code goes; one of the two is enough
    if (!isEmail(email)) fail('Please enter a valid email address.')
    if (password.length < 6) fail('Password must be at least 6 characters.')
    if (password.length > 200) fail('One of these details is too long. Please shorten it.')
    if (fullName.length < 2) fail('Please enter your name.')
    if (pin && !/^[1-9]\d{5}$/.test(pin)) fail('PIN code must be 6 digits.')
    if (!isMobile(phone) && !(byEmail && !phone)) fail('Please enter a valid 10-digit WhatsApp mobile number.')
    if (await one('SELECT id FROM users WHERE email = ?', [email])) fail('An account with this email already exists.', 409)

    if (isAdminEmail(email)) fail('This email is reserved for the shop. Please use Email sign in.', 403)
    if (fullName.length > 120 || town.length > 120 || address.length > 500) fail('One of these details is too long. Please shorten it.')

    // A number proven here lets OTP sign-in open this same account later. With email, a number is only noted.
    const otpAccount = byEmail ? null : await one('SELECT * FROM users WHERE verified_phone = ? LIMIT 1', [phone])
    if (otpAccount && !isPhoneOnly(otpAccount)) fail('This WhatsApp number already has an account. Please sign in with WhatsApp OTP.', 409)
    const key = byEmail ? emailKey(email) : phone
    if (body.otp) await checkOtp(key, body.otp)
    else {
      const sent = await sendOtp(req, key, byEmail ? email : null)
      if (sent.ok) return { needsOtp: true, sentTo: byEmail ? email : `+91 ${phone}`, cooldownSeconds: OTP_GAP, expiresInSeconds: 300 }
      if (byEmail) fail('We could not send the code by email right now. Please choose WhatsApp.', 502)
      // WhatsApp is down or its monthly limit is used up: do not turn the customer away.
      // The number stays unproven, so OTP sign-in will ask this account's password once.
    }

    let id
    try {
      id = (await run('INSERT INTO users (email, password_hash, role, full_name, phone, address, town, pin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [email, await hashPassword(password), 'customer', fullName, phone, address, town, pin])).insertId
    } catch (err) {
      if (isDuplicate(err)) fail('An account with this email already exists.', 409)
      throw err
    }
    if (body.otp) {
      if (!byEmail) await linkPhone({ id }, phone, otpAccount)
      await run('DELETE FROM whatsapp_otps WHERE phone = ?', [key])
    }
    await signIn(req, res, id)
    rememberBrowser(req, res, await one('SELECT * FROM users WHERE id = ?', [id]))
    throw new Reply({ user: await publicUser(id) }, 201)
  },

  async login({ req, res, body }) {
    const email = text(body.email).toLowerCase()
    const key = sha256(`${email}|${clientIp(req)}`) // 8 wrong tries per email and connection, then a 15 minute wait
    const fails = await one('SELECT COUNT(*) AS n FROM login_attempts WHERE attempt_key = ? AND created_at > (NOW() - INTERVAL 15 MINUTE)', [key])
    if (fails.n >= MAX_LOGIN_FAILS) fail('Too many wrong tries. Please wait 15 minutes and try again.', 429)
    const password = String(body.password ?? '').slice(0, 200)
    let user = await one('SELECT * FROM users WHERE email = ?', [email])
    if (user ? !await checkPassword(password, user.password_hash) : !(user = await firstAdmin(email, password))) {
      await run('INSERT INTO login_attempts (attempt_key) VALUES (?)', [key])
      fail('Incorrect email or password.', 401)
    }
    await run('DELETE FROM login_attempts WHERE attempt_key = ?', [key])
    await signIn(req, res, user.id)
    rememberBrowser(req, res, user)
    return { user: await publicUser(user.id) }
  },

  async 'send-whatsapp-otp'({ req, body }) {
    const phone = phone10(body.phone)
    if (!isMobile(phone)) fail('Please enter a valid 10-digit WhatsApp mobile number.')
    const sent = await sendOtp(req, phone)
    if (sent.unconfigured) fail('WhatsApp OTP is not configured yet. Please sign in with Email & Password.', 503, { unconfigured: true })
    if (!sent.ok) fail(sent.limitReached ? 'WhatsApp OTP is not available right now. Please sign in with email.' : 'Could not send the OTP on WhatsApp right now. Please try again or sign in with email.', 502, { unconfigured: false })
    const known = await one('SELECT id FROM users WHERE verified_phone = ? LIMIT 1', [phone]) || (await accountsNaming(phone))[0]
    return { ok: true, phone, isExistingUser: Boolean(known), cooldownSeconds: OTP_GAP, expiresInSeconds: 300 }
  },

  async 'verify-whatsapp-otp'({ req, res, body }) {
    const phone = phone10(body.phone)
    const fullName = text(body.fullName).slice(0, 120)
    if (!isMobile(phone)) fail('Please enter a valid 10-digit WhatsApp mobile number.')
    await checkOtp(phone, body.otp)

    const user = await userForVerifiedPhone(req, phone, { fullName, password: String(body.password ?? '').slice(0, 200), newAccount: body.newAccount === true })
    // The code stays good for the password step; its 5 tries cover both.
    if (!user) return { needsPassword: true }
    await run('DELETE FROM whatsapp_otps WHERE phone = ?', [phone])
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
    if (me) rememberBrowser(req, res, me)
    return { user: me ? await publicUser(me.id) : null, emailCode: isEmailConfigured(env) }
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
