import { useEffect } from 'react'
import { gsap, goTo, isCalm, settle, useScene } from '../lib/motion'
import { byId } from '../data/products'
import { Fit } from '../ui/Fit'
import { Bit, Mama, Pack } from '../ui/Pack'
import { Note } from '../ui/Note'
import { Icon } from '../ui/Icon'
import './opening.css'

// Two letters per block, so phones can stack the name as MA / MA / CO / CO.
// The hero keeps the earlier studio cutouts; every other chapter shows the current pack photos.
const studio = (id, file, w, h) => ({ ...byId[id], pack: { file, w, h } })
const granola = studio('classic-granola-bar', 'hero-granola', 664, 1143)
const oats = studio('mini-oats-cookies', 'hero-oats', 571, 645)
const nutella = studio('nutella-oats-bar', 'nutella-hand', 674, 1209)

const letters = (word) => [...word].map((l, i) => <span key={i} className="letter">{l}</span>)

/**
 * Screen one is the name itself, with the snacks in front of and behind the letters.
 * Mama sits inside the last O. Scrolling opens that O until it is the whole screen,
 * which is how Chapter 1 begins: no cut, the same Mama, now full size.
 */
export function Opening() {
  const root = useScene((q, { desk, calm, root }) => {
    if (calm) return

    const stage = q('.stage')[0]
    const portal = q('.portal')[0]
    const slot = q('.o-slot')[0]
    const lady = q('.portal .lady')[0]
    const box = (el) => {
      // Layout position, ignoring any transform GSAP has on the way up.
      let x = 0, y = 0, n = el
      while (n && n !== stage) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent }
      return { x, y, w: el.offsetWidth, h: el.offsetHeight }
    }
    const room = q('.room')[0]
    const W = () => stage.clientWidth
    const H = () => stage.clientHeight

    root.classList.add('live')

    // The O is a window cut with clip-path: the cocoa ring and the room behind it are both
    // full-size layers, so opening it never moves any layout.
    let o
    const measure = () => {
      const st = getComputedStyle(slot)
      o = {
        ...box(slot), W: W(), H: H(),
        bx: parseFloat(st.borderLeftWidth), by: parseFloat(st.borderTopWidth),
        rx: parseFloat(st.getPropertyValue('--rx')) / 100, ry: parseFloat(st.getPropertyValue('--ry')) / 100,
      }
    }
    const win = { open: 0 }
    const cut = () => {
      const mix = (from, to) => from + (to - from) * win.open
      const l = mix(o.x, -o.bx), t = mix(o.y, -o.by), r = mix(o.x + o.w, o.W + o.bx), b = mix(o.y + o.h, o.H + o.by)
      const rx = (r - l) * o.rx * (1 - win.open), ry = (b - t) * o.ry * (1 - win.open)
      const hole = (d, e) => `inset(${t + e}px ${o.W - r + d}px ${o.H - b + e}px ${l + d}px round ${Math.max(0, rx - d)}px / ${Math.max(0, ry - e)}px)`
      portal.style.clipPath = hole(0, 0)
      room.style.clipPath = hole(o.bx, o.by)
    }
    measure()

    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: root, start: 'top top', end: 'bottom bottom', scrub: 0.5, invalidateOnRefresh: true,
        onRefreshInit: measure, onRefresh: cut,
      },
    })

    tl.fromTo(win, { open: 0 }, { open: 1, duration: 1, ease: 'power2.inOut', onUpdate: cut }, 0)
    // Mama goes from a face in a window to a whole person in a room
    const peek = () => ((o.w - 2 * o.bx) * 0.8) / lady.offsetWidth
    tl.fromTo(lady, {
      x: () => o.x + o.w / 2 - (lady.offsetWidth * peek()) / 2,
      y: () => o.y + o.by + (o.h - 2 * o.by) * 0.1,
      scale: () => peek(),
    }, {
      x: () => (desk ? Math.min(W() * 0.535, W() - lady.offsetWidth - 124) : W() * 0.035),
      y: () => H() * 0.966 - lady.offsetHeight,
      scale: 1, duration: 1, ease: 'power2.inOut',
    }, 0)

    // Everything around it leaves past the camera
    tl.to(q('.w-mama'), { yPercent: -130, duration: 0.7, ease: 'power1.in' }, 0)
      .to(q('.w-coc'), { xPercent: -60, opacity: 0, duration: 0.6, ease: 'power1.in' }, 0.05)
      .to(q('.hand-bar'), { yPercent: 95, rotation: 10, duration: 0.6, ease: 'power1.in' }, 0)
      .to(q('.jar'), { xPercent: -130, yPercent: 30, rotation: -26, scale: 1.3, duration: 0.7, ease: 'power1.in' }, 0)
      .to(q('.bar'), { xPercent: 60, yPercent: -120, rotation: 48, scale: 1.2, duration: 0.7, ease: 'power1.in' }, 0)
      .to(q('.fly'), { x: (i) => [-420, 380, -300, 460, 240, -380][i % 6], y: (i) => [-260, -320, 300, 220, -380, 180][i % 6], scale: 2, duration: 0.8, ease: 'power1.in' }, 0)
      .to(q('.promise'), { y: 70, opacity: 0, duration: 0.3 }, 0)

    // Chapter 1 writes itself around her. Start states are set outside the timeline so a
    // refresh (resize, late fonts) cannot drop them.
    gsap.set(q('.amma'), { opacity: 0, scale: 0.82 })
    gsap.set(q('.brand .row'), { yPercent: 108 })
    gsap.set(q('.about'), { opacity: 0, y: 46 })
    gsap.set(q('.lady .note-words'), { opacity: 0, y: 12 })
    gsap.set(q('.lady .pen'), { strokeDashoffset: 1 })
    gsap.set(q('.lady .note-arrow'), { opacity: 0 })
    tl.to(q('.amma'), { opacity: 1, scale: 1, duration: 0.35 }, 0.85)
      .to(q('.brand .row'), { yPercent: 0, duration: 0.35, stagger: 0.09, ease: 'power3.out' }, 0.95)
      .to(q('.about'), { y: 0, opacity: 1, duration: 0.3 }, 1.3)
    q('.lady .note').forEach((n, i) => {
      const at = 1.42 + i * 0.22
      tl.to(n.querySelector('.note-words'), { opacity: 1, y: 0, duration: 0.14 }, at)
        .to(n.querySelector('.note-arrow'), { opacity: 1, duration: 0.02 }, at + 0.06)
        .to(n.querySelector('.pen'), { strokeDashoffset: 0, duration: 0.2 }, at + 0.06)
    })
    tl.to({}, { duration: 0.35 })

    return () => {
      root.classList.remove('live')
      portal.style.clipPath = room.style.clipPath = ''
    }
  })

  // Entrance, idle float and the dough-like letters. Independent of the scroll timeline.
  useEffect(() => {
    if (isCalm()) return
    const el = root.current
    const all = [...el.querySelectorAll('.letter')]
    const ctx = gsap.context(() => {
      gsap.from('.hand-bar .in', { yPercent: 70, duration: 1.3, ease: 'expo.out', delay: 0.1 })
      gsap.from('.jar .in', { y: -160, rotation: -22, duration: 1.2, ease: 'expo.out', delay: 0.15 })
      gsap.from('.bar .in', { x: 220, rotation: 40, duration: 1.2, ease: 'expo.out', delay: 0.2 })
      gsap.from('.fly .in', { scale: 0, rotation: 160, duration: 1.1, ease: 'expo.out', stagger: 0.05, delay: 0.25 })
    }, el)

    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return () => ctx.revert()

    const layers = [...el.querySelectorAll('[data-depth]')].map((n) => ({
      d: Number(n.dataset.depth),
      x: gsap.quickTo(n, 'x', { duration: 0.9, ease: 'power3' }),
      y: gsap.quickTo(n, 'y', { duration: 0.9, ease: 'power3' }),
    }))
    const stage = el.querySelector('.stage')
    const lines = [...el.querySelectorAll('.word .fit')].map((f) => ({ f, ls: [...f.querySelectorAll('.letter')] }))
    let raf = 0
    const move = (e) => {
      if (scrollY > innerHeight * 0.5) return
      const x = e.clientX / innerWidth - 0.5
      const y = e.clientY / innerHeight - 0.5
      layers.forEach((l) => { l.x(x * -l.d); l.y(y * -l.d * 0.7) })
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        // The letter under the pointer rises like dough, its neighbours make room.
        for (const { f, ls } of lines) {
          const base = parseFloat(f.style.getPropertyValue('--w')) || 60
          const r = f.getBoundingClientRect()
          const inside = e.clientY > r.top - 40 && e.clientY < r.bottom + 40
          const pull = ls.map((l) => {
            if (!inside) return 0
            const b = l.getBoundingClientRect()
            return Math.max(0, 1 - Math.abs(e.clientX - (b.left + b.width / 2)) / (r.width * 0.28))
          })
          const mean = pull.reduce((a, b) => a + b, 0) / pull.length
          ls.forEach((l, i) => l.style.setProperty('--w', Math.max(50, base + (pull[i] - mean) * 22).toFixed(1)))
        }
      })
    }
    const rest = () => { all.forEach((l) => l.style.removeProperty('--w')); layers.forEach((l) => { l.x(0); l.y(0) }) }
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerleave', rest)
    return () => { cancelAnimationFrame(raf); stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerleave', rest); ctx.revert() }
  }, [root])

  useEffect(() => { document.fonts.ready.then(settle) }, [])

  return (
    <section className="opening" ref={root} id="top" aria-label="Mama Coco">
      <div className="stage">
        <div className="word w-mama" aria-hidden="true">
          <div><Fit>{letters('MA')}</Fit></div>
          <div><Fit>{letters('MA')}</Fit></div>
        </div>

        <div className="fly f1"><div data-depth="26"><span className="in"><Bit img="almond-a" w={248} h={224} eager /></span></div></div>
        <div className="fly f2"><div data-depth="34"><span className="in"><Bit img="makhana-b" w={242} h={240} eager /></span></div></div>

        <div className="word w-coco" aria-hidden="true">
          <div className="w-coc"><Fit>{letters('CO')}</Fit></div>
          <div className="w-coc solo-c"><Fit>{letters('C')}</Fit></div>
          <div className="o-slot"><Mama small eager /></div>
        </div>

        <div className="bar"><div data-depth="46"><span className="in"><Pack product={granola} sizes="(min-width: 900px) 16vw, 28vw" eager alt="" /></span></div></div>
        <div className="jar"><div data-depth="70"><span className="in"><Pack product={oats} sizes="(min-width: 900px) 24vw, 46vw" eager alt="" /></span></div></div>
        <div className="hand-bar"><div data-depth="54"><span className="in"><Pack product={nutella} sizes="(min-width: 900px) 32vw, 64vw" eager alt="" /></span></div></div>

        <div className="fly f3"><div data-depth="90"><span className="in"><Bit img="cashew-a" w={234} h={300} eager /></span></div></div>
        <div className="fly f4"><div data-depth="110"><span className="in"><Bit img="hazel-c" w={273} h={249} eager /></span></div></div>
        <div className="fly f5"><div data-depth="60"><span className="in"><Bit img="oat-d" w={122} h={112} eager /></span></div></div>
        <div className="fly f6"><div data-depth="80"><span className="in"><Bit img="fruit-b" w={196} h={158} eager /></span></div></div>

        <div className="promise">
          <h1><span className="sr">Mama Coco. </span>Made with love. Devoured with joy.</h1>
          <p>Small-batch homemade treats, crafted for the moments worth sharing.</p>
          <a className="btn" href="#pantry" onClick={(e) => { e.preventDefault(); goTo('#pantry') }}><span>Open the pantry</span><Icon name="right" size={18} /></a>
        </div>

        <div className="portal"><div className="room">
          <div className="brand">
            <p className="amma" lang="ml" aria-hidden="true">അമ്മ</p>
            <h2>
              <span className="clip"><span className="row">She knows</span></span>{' '}
              <span className="clip"><span className="row">you’re</span></span>{' '}
              <span className="clip"><span className="row">hungry.</span></span>
            </h2>
            <div className="about">
              <p>Mama Coco is a home kitchen in Chelamattom, Ernakulam. Cookies, bars and mixes, made in small batches and packed in jars with her face on the front.</p>
              <p className="hand"><span lang="ml">അമ്മ</span> is Malayalam for mother. You knew that the moment she offered you food.</p>
            </div>
          </div>
          <div className="lady">
            <Mama eager alt="Mama Coco: a small smiling lady in green glasses, gold jhumkas and a white kasavu sari" />
            <Note className="m1" arrow="swoop">green specs. sees everything.</Note>
            <Note className="m2" arrow="left">jhumkas, because it’s a weekday</Note>
            <Note className="m3" arrow="up">the good sari, crumbs and all</Note>
          </div>
        </div></div>
      </div>
    </section>
  )
}
