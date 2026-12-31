import { useEffect, useRef, useState } from 'react'
import { site } from '../data/site'
import { useAuth } from '../lib/auth'
import { useCart } from '../lib/cart'
import { useCatalog } from '../lib/catalogStore'
import { rupees } from '../lib/order'
import { goTo } from '../lib/motion'
import { Link, navigate } from '../lib/router'
import { Mama } from './Pack'

const links = [
  ['/shop', 'Shop'],
  ['#pantry', 'The pantry'],
  ['#table', 'Spin the table'],
  ['#day', 'A day of snacks'],
  ['#seven', 'Signature 7'],
  ['#hamper', 'Gift hamper'],
]

export function Strip({ path = '/' }) {
  const { count, landed, total, setOpen, pulse, qtyOf } = useCart()
  const { user, isAdmin } = useAuth()
  const { byId } = useCatalog()
  const [pulled, setPulled] = useState(false)
  const [short, setShort] = useState(false)
  const [slip, setSlip] = useState(false)
  const root = useRef(null)
  const kept = pulse && qtyOf(pulse.id) > 0
  const isHome = path === '/' || path === ''

  useEffect(() => {
    const on = () => setShort(!isHome || scrollY > innerHeight * 0.4)
    on()
    addEventListener('scroll', on, { passive: true })
    return () => removeEventListener('scroll', on)
  }, [isHome])

  useEffect(() => {
    if (!pulse) return
    setSlip(true)
    const t = setTimeout(() => setSlip(false), 2400)
    return () => clearTimeout(t)
  }, [pulse])

  useEffect(() => {
    if (!pulled) return
    const key = (e) => { if (e.key === 'Escape') { setPulled(false); root.current?.querySelector('.strip-tab')?.focus() } }
    const away = (e) => { if (!root.current?.contains(e.target)) setPulled(false) }
    addEventListener('keydown', key)
    addEventListener('pointerdown', away)
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', away) }
  }, [pulled])

  const follow = (e, hash) => {
    e.preventDefault()
    setPulled(false)
    if (!isHome) {
      navigate('/')
      setTimeout(() => goTo(hash), 80)
    } else {
      goTo(hash)
    }
  }

  return (
    <header className="no-print">
      {isHome ? (
        <a className="skip" href="#pantry" onClick={(e) => follow(e, '#pantry')}>Skip to the snacks</a>
      ) : (
        <a className="skip" href="#main-content">Skip to content</a>
      )}
      <nav ref={root} className={`strip ${pulled ? 'pulled' : ''} ${short ? 'short' : ''}`} aria-label="Main">
        <button type="button" className="strip-tab" aria-expanded={pulled} aria-controls="strip-links" onClick={() => setPulled((v) => !v)}>
          <span className="strip-word" aria-hidden="true" />
          <Mama small eager />
          <span className="strip-cue">{pulled ? 'Close' : 'Menu'}</span>
        </button>
        <ul id="strip-links" className="strip-links" inert={!pulled}>
          {!isHome && (
            <li><Link to="/" onClick={() => setPulled(false)}>Home</Link></li>
          )}
          {links.filter(([to]) => to !== '#seven' || byId('signature-7')?.isActive !== false).map(([to, label]) => (
            <li key={to}>
              {to.startsWith('/') ? (
                <Link to={to} aria-current={path === to ? 'page' : undefined} onClick={() => setPulled(false)}>{label}</Link>
              ) : (
                <a href={to} onClick={(e) => follow(e, to)}>{label}</a>
              )}
            </li>
          ))}
          <li><Link to="/account" aria-current={path === '/account' ? 'page' : undefined} onClick={() => setPulled(false)}>{user ? 'My account' : 'Sign in'}</Link></li>
          {isAdmin && <li><Link to="/admin" aria-current={path === '/admin' ? 'page' : undefined} onClick={() => setPulled(false)}>Admin</Link></li>}
        </ul>
      </nav>
      <div className="corner">
        {isAdmin && (
          <Link className="corner-admin" to="/admin" aria-current={path === '/admin' ? 'page' : undefined}>Admin</Link>
        )}
        <Link className="corner-shop corner-hide-sm" to="/account" aria-current={path === '/account' ? 'page' : undefined} aria-label={user ? 'My account' : 'Sign in'}>
          {user ? 'Account' : 'Sign in'}
          {user && <i className="mc-online-dot" aria-hidden="true" />}
        </Link>
        <Link className="corner-shop" to="/shop" aria-current={path === '/shop' || path.startsWith('/snack/') ? 'page' : undefined}>Shop</Link>
        {path !== '/admin' && (
          <button type="button" className="corner-box" data-box onClick={() => setOpen(true)} aria-label={`Open your ${site.box}, ${count} ${count === 1 ? 'snack' : 'snacks'}${count ? `, ${rupees(total)}` : ''}`}>
            <span>{site.box}</span>
            <b key={pulse?.n ?? 0} className={pulse ? 'bump' : ''}>{landed}</b>
          </button>
        )}
        {pulse && byId(pulse.id) && (
          <p className={`slip ${slip && kept ? 'show' : ''}`} aria-hidden="true">
            <span>{byId(pulse.id).name}</span>
            <b>{rupees(total)}</b>
          </p>
        )}
      </div>
      <span className="sr" role="status">{kept ? `Added. ${count} in your ${site.box}, ${rupees(total)}.` : ''}</span>
    </header>
  )
}
