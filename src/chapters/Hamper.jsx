import { useEffect, useRef, useState } from 'react'
import { byId, products } from '../data/products'
import { site } from '../data/site'
import { useCart } from '../lib/cart'
import { gsap, isCalm } from '../lib/motion'
import { rupees } from '../lib/order'
import { Fit } from '../ui/Fit'
import { Mama, Pack } from '../ui/Pack'
import { Stepper } from '../ui/Buy'
import { Icon } from '../ui/Icon'
import './hamper.css'

const giftable = products.filter((p) => p.price)
const ROOM = 9 // packs drawn in the box before it switches to "+n more"
const TILT = [-6, 4, -2, 7, -5, 3, -4, 6, -1]

/** Chapter 6: a box you fill yourself. Everything picked drops in and stays visible. */
export function Hamper() {
  const { addHamper } = useCart()
  const [packs, setPacks] = useState([]) // [{ id, key }] in the order they were dropped in
  const [gift, setGift] = useState({ to: '', message: '' })
  const well = useRef(null)
  const serial = useRef(0)
  const dropped = useRef(null)

  const qtyOf = (id) => packs.filter((p) => p.id === id).length
  const total = packs.reduce((n, p) => n + byId[p.id].price, 0)
  const visible = packs.slice(-ROOM)

  const drop = (id) => {
    if (qtyOf(id) >= 20) return
    const key = ++serial.current
    dropped.current = key
    setPacks((s) => [...s, { id, key }])
  }
  const takeOut = (id, key) => setPacks((s) => {
    const at = key ? s.findIndex((p) => p.key === key) : s.findLastIndex((p) => p.id === id)
    return s.filter((_, i) => i !== at)
  })

  useEffect(() => {
    const el = well.current.querySelector(`[data-key="${dropped.current}"] .pack`)
    dropped.current = null
    if (!el || isCalm()) return
    gsap.fromTo(el, { y: -460, rotation: 22 }, { y: 0, rotation: 0, duration: 0.62, ease: 'bounce.out', clearProps: 'transform' })
  }, [packs])

  const send = () => {
    const picked = {}
    for (const p of packs) picked[p.id] = (picked[p.id] ?? 0) + 1
    addHamper(picked, { to: gift.to.trim(), message: gift.message.trim() })
    setPacks([])
    setGift({ to: '', message: '' })
  }

  return (
    <section className="hamper" id="hamper" aria-labelledby="hamper-title">
      <h2 id="hamper-title">
        <span><Fit>{`Pack a ${site.box}`}</Fit></span>{' '}
        <span><Fit>for someone</Fit></span>
      </h2>

      <div className="hamper-grid">
        <div className="gift">
          <div className="gift-box">
            <div className="gift-back" />
            <div className="gift-well" ref={well}>
              {visible.map((p, i) => {
                const pr = byId[p.id]
                const left = visible.length > 1 ? 13 + (i / (visible.length - 1)) * 74 : 50
                return (
                  <button
                    type="button"
                    className={`gift-item ${i % 2 ? 'behind' : ''}`}
                    key={p.key}
                    data-key={p.key}
                    aria-label={`Take one ${pr.name} out`}
                    onClick={() => takeOut(p.id, p.key)}
                    style={{ left: `${left}%`, rotate: `${TILT[p.key % TILT.length]}deg`, '--h': pr.shelf }}
                  >
                    <Pack product={pr} sizes="220px" alt="" />
                  </button>
                )
              })}
              {packs.length === 0 && <Mama small />}
            </div>
            <div className="gift-front" aria-hidden="true"><span className="gift-mark" /></div>
            <p className="gift-tag hand" aria-hidden="true">
              <span>{gift.to ? `For ${gift.to}` : 'For'}</span>
              <span>{gift.message || 'write them something'}</span>
            </p>
            {packs.length > ROOM && <p className="gift-more">+{packs.length - ROOM} more inside</p>}
          </div>
          <p className="gift-hint hand">{packs.length ? 'tap a pack to take it back out' : `empty ${site.box}. she’s waiting.`}</p>
        </div>

        <div className="picker">
          <ul className="picks">
            {giftable.map((p) => {
              const qty = qtyOf(p.id)
              return (
                <li key={p.id} className={qty ? 'on' : ''}>
                  <span className="pick-thumb"><Pack product={p} sizes="72px" alt="" /></span>
                  <span className="pick-name">{p.name}<small>{p.weight}, {rupees(p.price)}</small></span>
                  {qty
                    ? <Stepper name={`${p.name} in the hamper`} qty={qty} onChange={(n) => (n > qty ? drop(p.id) : takeOut(p.id))} />
                    : <button type="button" className="round small" onClick={() => drop(p.id)} aria-label={`Put ${p.name} in the hamper`}><Icon name="plus" size={18} /></button>}
                </li>
              )
            })}
          </ul>
          <div className="gift-form">
            <label>Who is it for?<input value={gift.to} maxLength={40} onChange={(e) => setGift((g) => ({ ...g, to: e.target.value }))} /></label>
            <label>A line for the tag<input value={gift.message} maxLength={90} onChange={(e) => setGift((g) => ({ ...g, message: e.target.value }))} /></label>
          </div>
          <div className="gift-sum">
            <p aria-live="polite"><b>{rupees(total)}</b><span>{packs.length === 0 ? 'Pick at least one snack' : `${packs.length} ${packs.length === 1 ? 'pack' : 'packs'} in the hamper`}</span></p>
            <button type="button" className="btn" disabled={!packs.length} onClick={send}><span>Continue to order</span><Icon name="right" size={18} /></button>
          </div>
        </div>
      </div>
    </section>
  )
}
