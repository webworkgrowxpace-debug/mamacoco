// The last order placed on this device, so a guest who closed the page can still find it.
const KEY = 'mamacoco_last_order'

export function rememberOrder(order) {
  if (!order?.orderNumber || !order.receiptToken) return
  try { localStorage.setItem(KEY, JSON.stringify({ number: order.orderNumber, token: order.receiptToken })) } catch { /* private mode */ }
}

export function lastOrder() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY))
    return o?.number && o.token ? { number: o.number, path: `/order/${encodeURIComponent(o.number)}?token=${encodeURIComponent(o.token)}` } : null
  } catch { return null }
}
