import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { byId as staticById } from '../data/products'
import { useCatalog } from './catalogStore'
import { fly } from './fly'

const CartContext = createContext(null)
const KEY = 'mama-coco-box-v2'
const MAX_QTY = 50 // the server refuses more than this per pack

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) ?? {}
    const items = Object.fromEntries(
      Object.entries(saved.items ?? {}).filter(([id, qty]) => staticById[id] && Number.isInteger(qty) && qty > 0 && qty <= MAX_QTY),
    )
    return { items, gift: saved.gift ?? null }
  } catch {
    return { items: {}, gift: null }
  }
}

export function CartProvider({ children }) {
  const { byId } = useCatalog()
  const [state, setState] = useState(restore)
  const [open, setOpen] = useState(false)
  const [pulse, setPulse] = useState(null)
  const [air, setAir] = useState(0)

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* private mode */ }
  }, [state])

  const setQty = useCallback((id, qty) => setState((s) => {
    const currentQty = s.items[id] ?? 0
    if (qty > currentQty && byId(id)?.inStock === false) return s
    const items = { ...s.items }
    if (qty > 0) items[id] = Math.min(qty, MAX_QTY)
    else delete items[id]
    return { items, gift: Object.keys(items).length ? s.gift : null }
  }), [byId])

  const add = useCallback((id, from) => {
    if (byId(id)?.inStock === false) return
    setState((s) => ({ ...s, items: { ...s.items, [id]: Math.min((s.items[id] ?? 0) + 1, MAX_QTY) } }))
    const land = () => setPulse((p) => ({ id, n: (p?.n ?? 0) + 1 }))
    if (from && fly(id, from, () => { setAir((n) => n - 1); land() })) setAir((n) => n + 1)
    else land()
  }, [byId])

  const addHamper = useCallback((picked, gift) => {
    setState((s) => {
      const items = { ...s.items }
      for (const [id, qty] of Object.entries(picked)) {
        if (byId(id)?.inStock === false) continue
        items[id] = Math.min((items[id] ?? 0) + qty, MAX_QTY)
      }
      return { items, gift }
    })
    setOpen(true)
  }, [byId])

  const clearGift = useCallback(() => setState((s) => ({ ...s, gift: null })), [])
  const clear = useCallback(() => setState({ items: {}, gift: null }), [])

  const value = useMemo(() => {
    const lines = Object.entries(state.items)
      .map(([id, qty]) => ({ product: byId(id), qty }))
      .filter((l) => Boolean(l.product))
    const count = lines.reduce((n, l) => n + l.qty, 0)
    return {
      lines,
      gift: state.gift,
      count,
      landed: Math.max(0, count - air),
      total: lines.reduce((n, l) => n + l.qty * (l.product.price ?? 0), 0),
      qtyOf: (id) => state.items[id] ?? 0,
      open, setOpen, pulse, setQty, add, addHamper, clearGift, clear,
    }
  }, [state, byId, open, pulse, air, setQty, add, addHamper, clearGift, clear])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export const useCart = () => useContext(CartContext)
