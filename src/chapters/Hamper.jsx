import { useEffect, useMemo, useRef, useState } from 'react'
import { byId as staticById, products, sizesOf } from '../data/products'
import { site } from '../data/site'
import { useCart } from '../lib/cart'
import { useCatalog } from '../lib/catalogStore'
import { gsap, isCalm } from '../lib/motion'
import { askPriceUrl, rupees } from '../lib/order'
import { packFor } from '../lib/pack'
import { Fit } from '../ui/Fit'
import { Mama, Pack } from '../ui/Pack'
import { Stepper } from '../ui/Buy'
import { Icon } from '../ui/Icon'
import './hamper.css'

const budgets = [300, 500, 1000]
const ROOM = 9 // packs drawn in the box before it switches to "+n more"
const TILT = [-6, 4, -2, 7, -5, 3, -4, 6, -1]

/** Chapter 6: a box you fill yourself. Everything picked drops in and stays visible. */
export function Hamper() {
  const { addHamper } = useCart()
  const { byId } = useCatalog()
  const [packs, setPacks] = useState([]) // [{ id, key, mama }] in the order they were dropped in
  const [gift, setGift] = useState({ to: '', message: '' })
  const well = useRef(null)
  const serial = useRef(0)
  const dropped = useRef([])

  const allPicks = useMemo(() => {
    return products
      .flatMap(sizesOf)
      .map((base) => {
        const live = byId(base.id) || base
        return {
          ...base,
          ...live,
          pack: live.pack || base.pack,
          shelf: base.shelf ?? 1,
        }
      })
      .filter((p) => p.isActive !== false)
  }, [byId])

  const pickById = useMemo(
    () => Object.fromEntries(allPicks.map((p) => [p.id, p])),
    [allPicks],
  )

  const getSku = (id) => pickById[id] || byId(id) || staticById[id]

  const autoPackable = useMemo(
    () => allPicks.filter((p) => p.price != null && p.price > 0 && p.inStock !== false),
    [allPicks],
  )

  const cheapest = useMemo(
    () => (autoPackable.length ? Math.min(...autoPackable.map((p) => p.price)) : Infinity),
    [autoPackable],
  )

  const qtyOf = (id) => packs.filter((p) => p.id === id).length
  const total = packs.reduce((n, p) => n + (getSku(p.id)?.price ?? 0), 0)
  const visible = packs.slice(-ROOM)

  const drop = (id) => {
    const sku = getSku(id)
    if (!sku?.price || sku.inStock === false) return
    if (qtyOf(id) >= 20) return
    const key = ++serial.current
    dropped.current = [key]
    setPacks((s) => [...s, { id, key }])
  }

  // Mama fills the rest up to a budget. What you picked yourself stays, her own last try goes back.
  const mine = packs.filter((p) => !p.mama)
  const spent = mine.reduce((n, p) => n + (getSku(p.id)?.price ?? 0), 0)
  const letMama = (budget) => {
    const fresh = packFor(budget, autoPackable, mine.map((p) => p.id), packs.filter((p) => p.mama).map((p) => p.id)).map((id) => ({ id, key: ++serial.current, mama: true }))
    dropped.current = fresh.map((p) => p.key)
    setPacks([...mine, ...fresh])
  }
  const takeOut = (id, key) => setPacks((s) => {
    const at = key ? s.findIndex((p) => p.key === key) : s.findLastIndex((p) => p.id === id)
    return s.filter((_, i) => i !== at)
  })

  useEffect(() => {
    const els = dropped.current.map((key) => well.current.querySelector(`[data-key="${key}"] > *`)).filter(Boolean)
    dropped.current = []
    if (!els.length || isCalm()) return
    gsap.fromTo(els, { y: -460, rotation: (i) => (i % 2 ? -22 : 22), autoAlpha: 0 }, { y: 0, rotation: 0, duration: 0.62, ease: 'bounce.out', stagger: 0.09, clearProps: 'transform' })
    gsap.to(els, { autoAlpha: 1, duration: 0.08, stagger: 0.09, clearProps: 'opacity,visibility' })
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
                const pr = getSku(p.id)
                if (!pr) return null
                const long = pr.pack.w > pr.pack.h * 1.6 // a wrapper lying down would vanish in the box, so it stands on end
                const wide = (pr.shelf * pr.pack.w) / pr.pack.h
                const gap = Math.min(27, 74 / (visible.length - 1 || 1)) // a few packs huddle in the middle
                const left = 50 + (i - (visible.length - 1) / 2) * gap
                return (
                  <button
                    type="button"
                    className={`gift-item ${i % 2 ? 'behind' : ''} ${long ? 'long' : ''}`}
                    key={p.key}
                    data-key={p.key}
                    aria-label={`Take one ${pr.name} out`}
                    onClick={() => takeOut(p.id, p.key)}
                    style={{ '--x': `${left}%`, rotate: `${TILT[p.key % TILT.length]}deg`, '--h': pr.shelf, '--w': wide.toFixed(3), '--half': ((long ? pr.shelf : wide) / 2).toFixed(3) }}
                  >
                    {long ? <span className="on-end"><Pack product={pr} sizes="220px" alt="" /></span> : <Pack product={pr} sizes="220px" alt="" />}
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
          <p className="gift-hint hand">{packs.length ? <><b>{rupees(total)}</b> tap a pack to take it back out</> : `empty ${site.box}. she’s waiting.`}</p>
        </div>

        <div className="picker">
          <div className="mama-packs">
            <h3 id="mama-packs">Can’t choose? Let Mama pack it.</h3>
            <div role="group" aria-labelledby="mama-packs">
              {budgets.map((b) => (
                <button type="button" className="btn" key={b} disabled={spent + cheapest > b} onClick={() => letMama(b)}><span>Up to <b>{rupees(b)}</b></span></button>
              ))}
            </div>
            <p className="hand" aria-hidden="true">{packs.some((p) => p.mama) ? 'press again, she’ll change her mind' : 'or pick them yourself, below'}</p>
          </div>
          <ul className="picks">
            {allPicks.map((p) => {
              const qty = qtyOf(p.id)
              const outOfStock = p.inStock === false
              return (
                <li key={p.id} className={qty ? 'on' : ''}>
                  <span className="pick-thumb"><Pack product={p} sizes="72px" alt="" /></span>
                  <span className="pick-name">
                    {p.name}
                    <small>
                      {p.weight}, {p.price ? rupees(p.price) : 'Price on WhatsApp'}
                      {p.egg && ', has eggs'}
                      {outOfStock && ' · Out of stock'}
                    </small>
                  </span>
                  {outOfStock ? (
                    <span className="mc-pill">Sold out</span>
                  ) : !p.price ? (
                    <a
                      className="round small"
                      href={askPriceUrl(p)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Ask the price of ${p.name} on WhatsApp`}
                      title="Ask the price on WhatsApp"
                    >
                      <Icon name="out" size={16} />
                    </a>
                  ) : qty ? (
                    <Stepper name={`${p.name} in the hamper`} qty={qty} onChange={(n) => (n > qty ? drop(p.id) : takeOut(p.id))} />
                  ) : (
                    <button type="button" className="round small" onClick={() => drop(p.id)} aria-label={`Put ${p.name} in the hamper`}><Icon name="plus" size={18} /></button>
                  )}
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
