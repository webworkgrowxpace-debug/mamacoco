import { useEffect, useRef, useState } from 'react'
import { byId } from '../data/products'
import { site } from '../data/site'
import { useCart } from '../lib/cart'
import { rupees } from '../lib/order'
import { goTo } from '../lib/motion'
import { Mama } from './Pack'

const links = [
  ['#pantry', 'The pantry'],
  ['#table', 'Spin the table'],
  ['#day', 'A day of snacks'],
  ['#seven', 'Signature 7'],
  ['#hamper', 'Gift hamper'],
]

/** Navigation as the cocoa seal strip that hangs over every Mama Coco lid. */
export function Strip() {
  const { count, landed, total, setOpen, pulse, qtyOf } = useCart()
  const [pulled, setPulled] = useState(false)
  const [short, setShort] = useState(false)
  const [slip, setSlip] = useState(false)
  const root = useRef(null)
  const kept = pulse && qtyOf(pulse.id) > 0 // it may have been taken out again while still in the air

  useEffect(() => {
    const on = () => setShort(scrollY > innerHeight * 0.4)
    on()
    addEventListener('scroll', on, { passive: true })
    return () => removeEventListener('scroll', on)
  }, [])

  // The packing slip peeks out for a moment each time a snack lands.
  useEffect(() => {
    if (!pulse) return
    setSlip(true)
    const t = setTimeout(() => setSlip(false), 2400)
    return () => clearTimeout(t)
  }, [pulse])

  useEffect(() => {
    if (!pulled) return
    const key = (e) => { if (e.key === 'Escape') { setPulled(false); root.current.querySelector('.strip-tab').focus() } }
    const away = (e) => { if (!root.current.contains(e.target)) setPulled(false) }
    addEventListener('keydown', key)
    addEventListener('pointerdown', away)
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', away) }
  }, [pulled])

  const follow = (e, hash) => { e.preventDefault(); setPulled(false); goTo(hash) }

  return (
    <header>
      <a className="skip" href="#pantry" onClick={(e) => follow(e, '#pantry')}>Skip to the snacks</a>
      <nav ref={root} className={`strip ${pulled ? 'pulled' : ''} ${short ? 'short' : ''}`} aria-label="Main">
        <button type="button" className="strip-tab" aria-expanded={pulled} aria-controls="strip-links" onClick={() => setPulled((v) => !v)}>
          <span className="strip-word" aria-hidden="true" />
          <Mama small eager />
          <span className="strip-cue">{pulled ? 'Close' : 'Menu'}</span>
        </button>
        <ul id="strip-links" className="strip-links" inert={!pulled}>
          {links.map(([hash, label]) => (
            <li key={hash}><a href={hash} onClick={(e) => follow(e, hash)}>{label}</a></li>
          ))}
        </ul>
      </nav>
      <div className="corner">
        <a className="corner-shop" href="#pantry" onClick={(e) => follow(e, '#pantry')}>Shop</a>
        <button type="button" className="corner-box" data-box onClick={() => setOpen(true)} aria-label={`Open your ${site.box}, ${count} ${count === 1 ? 'snack' : 'snacks'}${count ? `, ${rupees(total)}` : ''}`}>
          <span>{site.box}</span>
          <b key={pulse?.n ?? 0} className={pulse ? 'bump' : ''}>{landed}</b>
        </button>
        {pulse && (
          <p className={`slip ${slip && kept ? 'show' : ''}`} aria-hidden="true">
            <span>{byId[pulse.id].name}</span>
            <b>{rupees(total)}</b>
          </p>
        )}
      </div>
      <span className="sr" role="status">{kept ? `Added. ${count} in your ${site.box}, ${rupees(total)}.` : ''}</span>
    </header>
  )
}

