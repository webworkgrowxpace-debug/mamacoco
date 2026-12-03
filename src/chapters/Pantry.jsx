import { useLayoutEffect, useRef, useState } from 'react'
import { categories, products } from '../data/products'
import { gsap, isCalm, settle, useScene } from '../lib/motion'
import { Fit } from '../ui/Fit'
import { Bit, Pack } from '../ui/Pack'
import { Buy, Price, Weight } from '../ui/Buy'
import './pantry.css'

const shelfNote = {
  cookies: 'top shelf. nice try.',
  choco: 'usually hidden behind the rice',
  bars: 'for pockets and school bags',
  mixes: 'one spoon, then one more',
}

/** The shop: one real shelf per category, with the price labels on the shelf edge. */
export function Pantry({ openSnack }) {
  const [filter, setFilter] = useState('all')
  const shown = filter === 'all' ? categories : categories.filter((c) => c.id === filter)
  const shelves = useRef(null)
  const first = useRef(true)

  const root = useScene((q, { calm }) => {
    if (calm) return
    q('.shelf-name').forEach((n, i) => {
      const from = i % 2 ? 4 : -4
      gsap.fromTo(n, { xPercent: from }, { xPercent: -from, ease: 'none', scrollTrigger: { trigger: n.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } })
    })
  }, [filter])

  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    settle()
    if (isCalm()) return
    const t = gsap.from(shelves.current.querySelectorAll('.spot-pack .pack'), { y: -110, rotation: (i) => (i % 2 ? 6 : -6), duration: 0.7, ease: 'bounce.out', stagger: 0.045, clearProps: 'transform' })
    return () => t.revert()
  }, [filter])

  return (
    <section className="pantry" id="pantry" ref={root} aria-labelledby="pantry-title">
      <div className="pantry-head">
        <h2 id="pantry-title"><Fit>The pantry</Fit></h2>
        <div className="tabs" role="group" aria-label="Show">
          {[{ id: 'all', label: 'Everything' }, ...categories].map((c) => (
            <button type="button" key={c.id} aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>{c.label}</button>
          ))}
        </div>
      </div>

      <div ref={shelves} className={filter === 'all' ? 'shelves' : 'shelves solo'}>
        {shown.map((c) => {
          const items = products.filter((p) => p.category === c.id)
          return (
            <section className={`shelf s-${c.id}`} key={c.id} aria-label={c.label}>
              <p className="shelf-name" aria-hidden="true"><Fit>{c.label}</Fit></p>
              <p className="shelf-note hand" aria-hidden="true">{shelfNote[c.id]}</p>
              <ul style={{ '--n': items.length }}>
                {items.map((p) => (
                  <li className="spot" key={p.id}>
                    <button type="button" className="spot-pack" onClick={() => openSnack(p.id)} aria-label={`Explore ${p.name}`}>
                      <Pack product={p} sizes="(min-width: 900px) 24vw, 46vw" alt="" style={{ '--h': p.shelf }} />
                    </button>
                    <div className="spot-label">
                      <h3>{p.name}</h3>
                      <p><Price product={p} /><Weight product={p} /></p>
                      <Buy product={p} label="Add" />
                    </div>
                  </li>
                ))}
                {/* Two to a shelf on phones, so an odd one leaves a gap. Nobody saw anything. */}
                {items.length % 2 === 1 && <li className="gone" aria-hidden="true"><p className="hand">there was one here</p><Bit img="cookie-broken" w={444} h={198} /></li>}
              </ul>
            </section>
          )
        })}
      </div>
    </section>
  )
}
