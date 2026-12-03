import { useState } from 'react'
import { site } from '../data/site'
import { useCart } from '../lib/cart'
import { goTo } from '../lib/motion'
import { orderMessage, rupees, whatsappUrl } from '../lib/order'
import { Sheet } from './Sheet'
import { Pack, Mama } from './Pack'
import { Stepper } from './Buy'
import { Icon } from './Icon'

/** The box: a packing slip you can edit, ending in the WhatsApp order. */
export function CartDrawer() {
  const { lines, total, gift, clearGift, open, setOpen, setQty } = useCart()
  const [customer, setCustomer] = useState({ name: '', city: '', pincode: '' })
  const [tried, setTried] = useState(false)
  const close = () => setOpen(false)

  const problems = {
    name: !customer.name.trim() && 'Tell us who to pack it for.',
    city: !customer.city.trim() && 'Add your town or city.',
    pincode: customer.pincode.length !== 6 && 'Enter all 6 digits.',
  }
  const field = (key) => ({
    value: customer[key],
    'aria-invalid': tried && problems[key] ? true : undefined,
    'aria-describedby': tried && problems[key] ? `err-${key}` : undefined,
    onChange: (e) => {
      const v = key === 'pincode' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value
      setCustomer((c) => ({ ...c, [key]: v }))
    },
  })
  const error = (key) => tried && problems[key] && <em id={`err-${key}`}>{problems[key]}</em>

  const send = (e) => {
    e.preventDefault()
    setTried(true)
    const first = Object.keys(problems).find((k) => problems[k])
    if (first) { e.currentTarget.elements[first].focus(); return }
    window.open(whatsappUrl(orderMessage({ lines, total, customer, gift })), '_blank', 'noopener,noreferrer')
  }

  return (
    <Sheet open={open} onClose={close} className="cart" label={`Your ${site.box}`}>
      <div className="cart-head">
        <h2>Your {site.box}</h2>
        <button type="button" className="round" onClick={close} aria-label={`Close your ${site.box}`}><Icon name="close" /></button>
      </div>

      {lines.length === 0 ? (
        <div className="cart-empty">
          <p>Nothing in here yet.</p>
          <p className="hand">She’s looking at you.</p>
          <button type="button" className="btn" onClick={() => { close(); setTimeout(() => goTo('#pantry'), 60) }}><span>Raid the pantry</span><Icon name="right" size={16} /></button>
          <Mama small />
        </div>
      ) : (
        <div className="cart-body">
          <ul className="cart-lines">
            {lines.map(({ product, qty }) => (
              <li key={product.id}>
                <span className="cart-thumb" style={{ background: product.ground }}><Pack product={product} sizes="90px" alt="" /></span>
                <div>
                  <h3>{product.name}</h3>
                  <p>{product.weight}, {rupees(product.price)} each{product.egg && ', has eggs'}</p>
                  <div className="cart-controls">
                    <Stepper name={product.name} qty={qty} onChange={(n) => setQty(product.id, n)} />
                    <button type="button" className="bin" onClick={() => setQty(product.id, 0)} aria-label={`Remove ${product.name}`}><Icon name="bin" size={18} /></button>
                  </div>
                </div>
                <b>{rupees(product.price * qty)}</b>
              </li>
            ))}
          </ul>

          {gift && (
            <div className="cart-gift">
              <p className="hand">{gift.to ? `For ${gift.to}` : 'A gift'}{gift.message ? `: “${gift.message}”` : ''}</p>
              <button type="button" onClick={clearGift}>Not a gift</button>
            </div>
          )}

          <p className="cart-total"><span>Total</span><b>{rupees(total)}</b></p>

          <form className="cart-form" onSubmit={send} noValidate>
            <h3>Where should it go?</h3>
            <label>Name<input name="name" autoComplete="name" {...field('name')} />{error('name')}</label>
            <label>Town or city<input name="city" autoComplete="address-level2" {...field('city')} />{error('city')}</label>
            <label>Kerala pincode<input name="pincode" inputMode="numeric" autoComplete="postal-code" {...field('pincode')} />{error('pincode')}</label>
            <button type="submit" className="btn wide"><span>Send order on WhatsApp</span><Icon name="out" size={18} /></button>
            <p className="fine">WhatsApp opens with your order written out. Press send there, and Mama Coco confirms it with you.</p>
          </form>
        </div>
      )}
    </Sheet>
  )
}
