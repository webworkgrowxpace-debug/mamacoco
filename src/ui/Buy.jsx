import { useEffect, useRef, useState } from 'react'
import { site } from '../data/site'
import { useCart } from '../lib/cart'
import { useCatalog } from '../lib/catalogStore'
import { askPriceUrl, rupees } from '../lib/order'
import { EggMark, Icon } from './Icon'

export function Price({ product }) {
  return product.price ? <span className="price">{rupees(product.price)}</span> : <span className="price ask">Price on WhatsApp</span>
}

/** The weight, and the egg mark where the pack has one. `all` adds the other sizes it comes in. */
export function Weight({ product, all = false }) {
  const { byId } = useCatalog()
  return (
    <>
      <span>
        {product.weight}
        {all && product.sizes?.map((s) => {
          const live = byId(s.id) || s
          return live.price && live.isActive !== false ? `, or ${live.weight} at ${rupees(live.price)}` : ''
        })}
      </span>
      {product.egg && <EggMark short />}
    </>
  )
}

export function Stepper({ name, qty, onChange }) {
  return (
    <span className="stepper" role="group" aria-label={`Quantity of ${name}`}>
      <button type="button" onClick={(e) => onChange(qty - 1, e.currentTarget)} aria-label={`One less ${name}`}><Icon name="minus" size={16} /></button>
      <output aria-live="polite">{qty}</output>
      <button type="button" onClick={(e) => onChange(qty + 1, e.currentTarget)} aria-label={`One more ${name}`}><Icon name="plus" size={16} /></button>
    </span>
  )
}

/** Add button that turns into a quantity stepper once the snack is in the cart. */
export function Buy({ product, label = `Add to ${site.box}`, className = '' }) {
  const { qtyOf, add, setQty } = useCart()
  const qty = qtyOf(product.id)
  const box = useRef(null)
  const [hadFocus, setHadFocus] = useState(false)

  // Keep keyboard focus in place when the control swaps.
  useEffect(() => {
    if (!hadFocus) return
    box.current?.querySelector('button:last-of-type, .btn')?.focus({ preventScroll: true })
    setHadFocus(false)
  }, [hadFocus, qty])

  if (product.inStock === false) {
    return (
      <span className={`btn is-oos ${className}`} aria-disabled="true">
        <span>Sold out</span>
      </span>
    )
  }

  if (!product.price) {
    return (
      <a className={`btn ${className}`} href={askPriceUrl(product)} target="_blank" rel="noreferrer">
        <span>Ask the price</span><Icon name="out" size={16} />
      </a>
    )
  }
  return (
    <span className={`buy ${className}`} ref={box}>
      {qty === 0 ? (
        <button type="button" className="btn" aria-label={`${label}: ${product.name}`} onClick={(e) => { if (e.detail === 0) setHadFocus(true); add(product.id, e.currentTarget) }}>
          <span>{label}</span><Icon name="plus" size={16} />
        </button>
      ) : (
        <Stepper name={product.name} qty={qty} onChange={(n, from) => { if (n === 0) setHadFocus(true); if (n > qty) add(product.id, from); else setQty(product.id, n) }} />
      )}
    </span>
  )
}
