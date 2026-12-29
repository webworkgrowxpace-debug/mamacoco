// Reviews, only from people whose order was delivered.
import { currentUser } from './auth.js'
import { fail, text, whole } from './core.js'
import { all, one, run } from './db.js'
import { iso } from './orders.js'

const parentOf = async (id) => (await one('SELECT parent_id FROM products WHERE sku = ?', [id]))?.parent_id || id

/** The buyer's newest delivered order with this snack, and whether one is still on its way. */
async function boughtBy(user, productId) {
  const skus = new Set([productId, ...(await all('SELECT sku FROM products WHERE sku = ? OR parent_id = ?', [productId, productId])).map((r) => r.sku)])
  const rows = await all(
    `SELECT id, order_number, status, items_json FROM orders
     WHERE (user_id = ? OR phone = ?) AND status NOT IN ('cancelled', 'pending')
     ORDER BY (status = 'delivered') DESC, id DESC`, [user.id, user.verified_phone || null])
  const hit = rows.find((r) => JSON.parse(r.items_json).some((it) => skus.has(it.sku)))
  return { order: hit?.status === 'delivered' ? hit : null, onTheWay: Boolean(hit) && hit.status !== 'delivered' }
}

async function reviewsFor(productId, user) {
  const rows = await all('SELECT * FROM product_reviews WHERE product_id = ? ORDER BY updated_at DESC, id DESC', [productId])
  const reviews = rows.map((r) => ({
    id: r.id, productId: r.product_id, authorName: r.author_name, rating: r.rating, title: r.title, body: r.body,
    verified: true, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at), isMine: r.user_id === user?.id,
  }))
  const mine = reviews.find((r) => r.isMine) || null
  const bought = user ? await boughtBy(user, productId) : { order: null, onTheWay: false }
  const total = reviews.reduce((sum, r) => sum + r.rating, 0)
  return {
    reviews,
    summary: { count: reviews.length, average: reviews.length ? Math.round((total / reviews.length) * 10) / 10 : 0 },
    eligibility: { loggedIn: Boolean(user), canReview: Boolean(bought.order), onTheWay: bought.onTheWay, hasReviewed: Boolean(mine), orderNumber: bought.order?.order_number ?? null, existingReview: mine },
  }
}

export async function reviews({ req, query, body }) {
  const me = await currentUser(req)
  if (req.method === 'GET') {
    const id = text(query.product)
    if (!/^[a-z0-9-]+$/i.test(id)) fail('Valid product id is required.')
    return reviewsFor(await parentOf(id), me)
  }
  if (req.method !== 'POST') fail('Method not allowed', 405)
  if (!me) fail('Please sign in to write a review.', 401)

  const id = text(body.productId ?? body.product)
  const rating = whole(body.rating)
  const words = text(body.body)
  if (!/^[a-z0-9-]+$/i.test(id)) fail('Invalid snack.')
  if (rating < 1 || rating > 5) fail('Please select a star rating between 1 and 5.')
  if (words.length < 5 || words.length > 1000) fail('Please write a review between 5 and 1000 characters.')

  const productId = await parentOf(id)
  const bought = await boughtBy(me, productId)
  if (!bought.order) fail(bought.onTheWay ? 'You can review this snack once it has been delivered.' : 'Only customers who have received this snack can write a review.', 403)
  await run(
    `INSERT INTO product_reviews (product_id, user_id, order_id, order_number, author_name, rating, title, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE order_id = VALUES(order_id), order_number = VALUES(order_number), author_name = VALUES(author_name),
       rating = VALUES(rating), title = VALUES(title), body = VALUES(body), updated_at = CURRENT_TIMESTAMP`,
    [productId, me.id, bought.order.id, bought.order.order_number, me.full_name || 'Verified Customer', rating, text(body.title).slice(0, 140), words])
  return { ok: true, ...await reviewsFor(productId, me) }
}
