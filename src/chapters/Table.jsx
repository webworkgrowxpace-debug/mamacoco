import { useCallback, useEffect, useRef, useState } from 'react'
import { products } from '../data/products'
import { bitSize } from '../data/story'
import { useCatalog } from '../lib/catalogStore'
import { isCalm, whileVisible } from '../lib/motion'
import { Fit } from '../ui/Fit'
import { Bit, Pack } from '../ui/Pack'
import { Buy, Price, Weight } from '../ui/Buy'
import { Note } from '../ui/Note'
import { Icon } from '../ui/Icon'
import './table.css'

/** The table is laid again when a snack leaves the shop. */
export function Table({ openSnack }) {
  const { byId } = useCatalog()
  const seated = products.filter((p) => byId(p.id)?.isActive !== false)
  return seated.length ? <Turntable key={seated.map((p) => p.id).join()} products={seated} openSnack={openSnack} /> : null
}

/**
 * A round table seen from the chair. Every snack stands upright on a turntable:
 * drag it, use the arrows, or use the keyboard. Plain CSS transforms, no 3D engine.
 */
function Turntable({ products, openSnack }) {
  const { byId } = useCatalog()
  const N = products.length
  const STEP = (Math.PI * 2) / N
  const wrap = useCallback((i) => ((i % N) + N) % N, [N])
  const [active, setActive] = useState(0)
  const root = useRef(null)
  const ring = useRef(null)
  const disc = useRef(null)
  const turn = useRef(null)
  const state = useRef({ angle: 0, target: 0, raf: 0, on: false, drag: null, moved: 0, w: 0, rx: 0, ry: 0, narrow: false })
  const baseProduct = products[active]
  const liveProduct = byId(baseProduct.id)
  const product = liveProduct ? { ...baseProduct, ...liveProduct, pack: liveProduct.pack || baseProduct.pack } : baseProduct

  const place = useCallback((angle) => {
    const { rx, ry, narrow } = state.current
    // Where the first and second neighbour stand, as angles round the table.
    const first = narrow ? 1.15 : 0.73
    const second = narrow ? 1.5 : 1.4
    const reach = narrow ? 1 : 2 // neighbours on each side that stay on the table
    const seats = ring.current.children
    for (let i = 0; i < N; i++) {
      const a = i * STEP - angle
      const d = Math.atan2(Math.sin(a), Math.cos(a)) / STEP // steps from the front, signed
      const k = Math.abs(d)
      const at = Math.min(k, 1) * first + Math.min(Math.max(0, k - 1), 1.6) * (second - first)
      const x = Math.sign(d) * Math.sin(Math.min(at, Math.PI / 2)) * rx
      const y = (Math.cos(at) - 1) * ry
      const scale = k < 1 ? 1 - 0.48 * k : Math.max(0.3, 0.52 - 0.12 * (k - 1))
      const seen = Math.max(0, Math.min(1, (reach + 0.6 - k) / 0.6))
      const seat = seats[i].style
      seat.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`
      seat.zIndex = 100 - Math.round(k * 10)
      seat.opacity = seen.toFixed(3)
      seat.visibility = seen ? 'visible' : 'hidden'
    }
    disc.current.style.transform = `rotateX(var(--tilt)) rotateZ(${((angle * 180) / Math.PI).toFixed(2)}deg)`
  }, [N, STEP])

  // The disc and the places on it come from the same two radii, so nothing stands off the table.
  const measure = useCallback(() => {
    const s = state.current
    const el = ring.current
    s.w = el.clientWidth
    s.narrow = s.w < 700
    s.rx = Math.min(s.w * 0.45, 640)
    s.ry = s.narrow ? 40 : el.clientHeight * 0.2
    const lip = s.narrow ? 30 : 44 // table showing in front of the front snack
    const wide = Math.min(s.rx * (s.narrow ? 1.14 : 1.13), s.w * 0.52)
    const deep = s.ry + lip
    const foot = el.offsetTop + el.clientHeight - parseFloat(getComputedStyle(el.children[0]).bottom)
    const top = turn.current
    top.style.left = `${el.offsetLeft + s.w / 2 - wide}px`
    top.style.width = `${wide * 2}px`
    top.style.top = `${foot - s.ry - deep}px`
    top.style.height = `${deep * 2}px`
    top.style.setProperty('--tilt', `${Math.acos(deep / wide)}rad`)
    place(s.angle)
  }, [place])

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
  }, [run, N, STEP, wrap])

  useEffect(() => {
    const s = state.current
    const ro = new ResizeObserver(measure)
    ro.observe(ring.current)
    ro.observe(root.current)
    const stop = whileVisible(root.current, () => { s.on = true; run() }, () => { s.on = false; cancelAnimationFrame(s.raf) })
    return () => { ro.disconnect(); stop(); cancelAnimationFrame(s.raf) }
  }, [measure, run])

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

      <div className="turn" ref={turn} aria-hidden="true">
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
