import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { byId } from '../data/products'
import { fly } from './fly'

const CartContext = createContext(null)
const KEY = 'mama-coco-box-v2' // raise it when sizes or ids change, so an old cart never turns into something else

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) ?? {}
    const items = Object.fromEntries(
      Object.entries(saved.items ?? {}).filter(([id, qty]) => byId[id]?.price && Number.isInteger(qty) && qty > 0 && qty < 100),
    )
    return { items, gift: saved.gift ?? null }
  } catch {
    return { items: {}, gift: null }
  }
}

export function CartProvider({ children }) {
  const [state, setState] = useState(restore)
  const [open, setOpen] = useState(false)
  const [pulse, setPulse] = useState(null) // last product that landed, drives the cart feedback
  const [air, setAir] = useState(0) // packs still on their way to the snackBox button

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* private mode */ }
  }, [state])

  const setQty = useCallback((id, qty) => setState((s) => {
    const items = { ...s.items }
    if (qty > 0) items[id] = Math.min(qty, 99)
    else delete items[id]
    return { items, gift: Object.keys(items).length ? s.gift : null }
  }), [])

  /** One more of a snack. `from` is the pressed button: its pack then flies into the snackBox. */
  const add = useCallback((id, from) => {
    setState((s) => ({ ...s, items: { ...s.items, [id]: Math.min((s.items[id] ?? 0) + 1, 99) } }))
    const land = () => setPulse((p) => ({ id, n: (p?.n ?? 0) + 1 }))
    if (from && fly(id, from, () => { setAir((n) => n - 1); land() })) setAir((n) => n + 1)
    else land()
  }, [])

  const addHamper = useCallback((picked, gift) => {
    setState((s) => {
      const items = { ...s.items }
      for (const [id, qty] of Object.entries(picked)) items[id] = Math.min((items[id] ?? 0) + qty, 99)
      return { items, gift }
    })
    setOpen(true)
  }, [])

  const clearGift = useCallback(() => setState((s) => ({ ...s, gift: null })), [])

  const value = useMemo(() => {
    const lines = Object.entries(state.items).map(([id, qty]) => ({ product: byId[id], qty }))
    const count = lines.reduce((n, l) => n + l.qty, 0)
    return {
      lines,
      gift: state.gift,
      count,
      landed: Math.max(0, count - air), // what the counters show while packs are in the air
      total: lines.reduce((n, l) => n + l.qty * l.product.price, 0),
      qtyOf: (id) => state.items[id] ?? 0,
      open, setOpen, pulse, setQty, add, addHamper, clearGift,
    }
  }, [state, open, pulse, air, setQty, add, addHamper, clearGift])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export const useCart = () => useContext(CartContext)
