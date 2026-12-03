import { useCallback, useEffect, useRef, useState } from 'react'
import { products } from '../data/products'
import { bitSize } from '../data/story'
import { isCalm, whileVisible } from '../lib/motion'
import { Fit } from '../ui/Fit'
import { Bit, Pack } from '../ui/Pack'
import { Buy, Price, Weight } from '../ui/Buy'
import { Note } from '../ui/Note'
import { Icon } from '../ui/Icon'
import './table.css'

const N = products.length
const STEP = (Math.PI * 2) / N
const wrap = (i) => ((i % N) + N) % N

/**
 * A round table seen from the chair. Every snack stands upright on a turntable:
 * drag it, use the arrows, or use the keyboard. Plain CSS transforms, no 3D engine.
 */
export function Table({ openSnack }) {
  const [active, setActive] = useState(0)
  const root = useRef(null)
  const ring = useRef(null)
  const disc = useRef(null)
  const state = useRef({ angle: 0, target: 0, raf: 0, on: false, drag: null, moved: 0, w: 0, h: 0 })
  const product = products[active]

  const place = useCallback((angle) => {
    const { w, h } = state.current
    const rx = Math.min(w * 0.43, 780)
    const rise = h * 0.3
    const seats = ring.current.children
    for (let i = 0; i < N; i++) {
      const a = i * STEP - angle
      const depth = (Math.cos(a) + 1) / 2 // 1 is right in front of you
      const front = Math.max(0, Math.cos(Math.min(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) / STEP, 1) * (Math.PI / 2)))
      const scale = 0.2 + 0.42 * depth ** 1.5 + 0.38 * front
      seats[i].style.transform = `translate3d(${(Math.sin(a) * rx).toFixed(1)}px, ${((depth - 1) * rise).toFixed(1)}px, 0) scale(${scale.toFixed(4)})`
      seats[i].style.zIndex = Math.round(depth * 100)
    }
    disc.current.style.transform = `rotateX(74deg) rotateZ(${((angle * 180) / Math.PI).toFixed(2)}deg)`
  }, [])

  const run = useCallback(() => {
    const s = state.current
    cancelAnimationFrame(s.raf)
    const tick = () => {
      const gap = s.target - s.angle
      s.angle = Math.abs(gap) < 0.0008 ? s.target : s.angle + gap * (s.drag ? 0.35 : 0.11)
      place(s.angle)
      if (s.on && (s.drag || s.angle !== s.target)) s.raf = requestAnimationFrame(tick)
    }
    tick()
  }, [place])

  const go = useCallback((to) => {
    const s = state.current
    const now = Math.round(s.target / STEP)
    let d = wrap(to) - wrap(now)
    if (d > N / 2) d -= N
    if (d < -N / 2) d += N
    s.target = (now + d) * STEP
    if (isCalm()) s.angle = s.target
    setActive(wrap(to))
    run()
  }, [run])

  useEffect(() => {
    const s = state.current
    const ro = new ResizeObserver(() => {
      s.w = ring.current.clientWidth
      s.h = ring.current.clientHeight
      place(s.angle)
    })
    ro.observe(ring.current)
    const stop = whileVisible(root.current, () => { s.on = true; run() }, () => { s.on = false; cancelAnimationFrame(s.raf) })
    return () => { ro.disconnect(); stop(); cancelAnimationFrame(s.raf) }
  }, [place, run])

  const down = (e) => {
    if (e.button) return
    const s = state.current
    s.drag = { x: e.clientX, from: s.target, id: e.pointerId }
    s.moved = 0
  }
  const move = (e) => {
    const s = state.current
    if (!s.drag) return
    const dx = e.clientX - s.drag.x
    s.moved = Math.max(s.moved, Math.abs(dx))
    if (s.moved < 6) return
    if (!ring.current.hasPointerCapture(s.drag.id)) {
      ring.current.setPointerCapture(s.drag.id)
      ring.current.classList.add('dragging')
      run()
    }
    s.target = s.drag.from - dx / Math.min(s.w * 0.43, 560)
    setActive(wrap(Math.round(s.target / STEP)))
  }
  const up = (e) => {
    const s = state.current
    if (!s.drag) return
    const dx = e.clientX - s.drag.x
    // A short flick still turns the table by one.
    const from = Math.round(s.drag.from / STEP)
    let i = Math.round(s.target / STEP)
    if (i === from && Math.abs(dx) > 28) i = from - Math.sign(dx)
    s.drag = null
    ring.current.classList.remove('dragging')
    if (s.moved < 6) return
    s.target = i * STEP
    setActive(wrap(i))
    run()
  }
  const keys = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    go(active + (e.key === 'ArrowRight' ? 1 : -1))
    if (e.target.classList.contains('seat')) requestAnimationFrame(() => ring.current.querySelector('.front')?.focus({ preventScroll: true }))
  }

  return (
    <section className="table" id="table" ref={root} aria-roledescription="carousel" aria-label="Spin the table" style={{ '--ground': product.ground, '--ink': product.ink }} onKeyDown={keys}>
      <p className="table-big" aria-hidden="true" key={product.id}>
        {product.big.map((l) => <span key={l}><Fit>{l}</Fit></span>)}
      </p>

      <div className="turn" aria-hidden="true">
        <div className="turn-disc" ref={disc}>
          <svg viewBox="0 0 400 400">
            <circle className="top" cx="200" cy="200" r="199" />
            <circle className="line" cx="200" cy="200" r="190" />
            <circle className="line" cx="200" cy="200" r="150" />
            <path id="turn-path" d="M200 36a164 164 0 1 1 0 328a164 164 0 1 1 0-328" fill="none" />
            <text><textPath href="#turn-path" textLength="1018" lengthAdjust="spacing">HOMEMADE WITH LOVE • HOMEMADE WITH LOVE • HOMEMADE WITH LOVE • </textPath></text>
          </svg>
        </div>
      </div>

      <div className="ring" ref={ring} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {products.map((p, i) => (
          <button
            type="button"
            key={p.id}
            className={`seat ${i === active ? 'front' : ''}`}
            tabIndex={i === active ? 0 : -1}
            aria-label={i === active ? `Explore ${p.name}` : `Bring ${p.name} to the front`}
            onClick={() => {
              if (state.current.moved > 6) return
              if (i === active) openSnack(p.id)
              else go(i)
            }}
          >
            <Pack product={p} sizes="(min-width: 900px) 30vw, 66vw" alt="" style={{ '--h': p.shelf }} />
          </button>
        ))}
      </div>

      <div className="table-bits" key={`b-${product.id}`} aria-hidden="true">
        {product.bits.map((b, i) => <Bit key={b} img={b} className={`tb${i}`} w={bitSize[b][0]} h={bitSize[b][1]} />)}
      </div>

      <div className="table-card">
        <div aria-live="polite">
          <h2 key={product.id}>{product.name}</h2>
          <p>{product.line}</p>
          <p className="table-cost"><Price product={product} /><Weight product={product} /></p>
        </div>
        <div className="table-act">
          <button type="button" className="btn line" onClick={() => openSnack(product.id)}><span>Explore product</span></button>
          <Buy product={product} />
        </div>
      </div>

      <div className="table-turn">
        <button type="button" className="round" onClick={() => go(active - 1)} aria-label="Previous snack"><Icon name="left" /></button>
        <button type="button" className="round" onClick={() => go(active + 1)} aria-label="Next snack"><Icon name="right" /></button>
        <span className="hand">or just drag</span>
      </div>
      <Note className="table-note" key={`n-${product.id}`}>{product.note}</Note>
    </section>
  )
}
