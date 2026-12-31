import { useEffect, useRef } from 'react'
import { gsap, ScrollTrigger, settle, useScene } from '../lib/motion'
import { bitSize, day as wholeDay } from '../data/story'
import { byId as staticById } from '../data/products'
import { useCatalog } from '../lib/catalogStore'
import { Bit, Pack } from '../ui/Pack'
import { Buy, Price, Weight } from '../ui/Buy'
import { Icon } from '../ui/Icon'
import './day.css'

function clockAt(day, p) {
  // p runs 0 to N-1 across the panels. Minutes are read off the panels themselves.
  const i = Math.min(day.length - 2, Math.floor(p))
  const m = Math.round((day[i].at + (day[i + 1].at - day[i].at) * (p - i)) / 5) * 5
  const h = Math.floor(m / 60)
  return [h % 12 || 12, String(m % 60).padStart(2, '0'), h < 12 ? 'am' : 'pm']
}
const label = ([h, m, ap]) => `${h}${m === '00' ? '' : `:${m}`} ${ap}`

/** Snacks that left the shop drop out of the day. A walk needs at least two stops. */
export function Day({ openSnack }) {
  const { byId } = useCatalog()
  const day = wholeDay.filter((d) => byId(d.product)?.isActive !== false)
  const key = day.map((d) => d.product).join()
  useEffect(settle, [key])
  return day.length > 1 ? <Walk key={key} day={day} openSnack={openSnack} /> : null
}

/** Chapter 4, second half: scrolling down walks sideways from breakfast to the midnight raid. */
function Walk({ day, openSnack }) {
  const N = day.length
  const { byId } = useCatalog()
  const clock = useRef(null)
  const jump = useRef(null)

  const root = useScene((q, { desk, calm, root }) => {
    const track = q('.day-track')[0]
    const panels = q('.day-panel')
    const stops = q('.day-stops button')
    const paint = (at) => {
      const p = gsap.utils.clamp(0, N - 1, at)
      const i = Math.min(N - 2, Math.floor(p))
      const t = gsap.utils.clamp(0, 1, (p - i - 0.3) / 0.4)
      root.style.setProperty('--ground', gsap.utils.interpolate(day[i].ground, day[i + 1].ground, t))
      root.style.setProperty('--ink', t < 0.5 ? day[i].ink : day[i + 1].ink)
      root.style.setProperty('--p', (p / (N - 1)).toFixed(4))
      stops.forEach((b, n) => (n === Math.round(p) ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')))
      const [h, m, ap] = clockAt(day, p)
      const c = clock.current
      if (c.dataset.t !== `${h}${m}${ap}`) {
        c.dataset.t = `${h}${m}${ap}`
        // Two fixed cells for the hour, so going from 9 to 10 never moves the digits.
        c.children[0].children[0].style.opacity = h > 9 ? 1 : 0
        c.children[0].children[1].textContent = h % 10
        c.children[2].textContent = m
        c.children[3].textContent = ap
      }
    }
    paint(0)

    if (desk && !calm) {
      root.classList.add('live')
      // Words and loose bits slide at their own speed while their panel passes.
      const loose = panels.map((p) => ({
        say: gsap.quickSetter(p.querySelector('.day-say'), 'x', 'px'),
        bits: [...p.querySelectorAll('.bit')].map((b) => [gsap.quickSetter(b, 'x', 'px'), gsap.quickSetter(b, 'rotation', 'deg')]),
      }))
      const slide = (at) => loose.forEach((l, i) => {
        const d = gsap.utils.clamp(-1, 1, i - at)
        l.say(d * innerWidth * 0.16)
        l.bits.forEach(([x, r], n) => { x(d * innerWidth * (0.24 + n * 0.12)); r(d * -70) })
      })
      slide(0)
      const tween = gsap.to(track, {
        x: () => innerWidth - track.scrollWidth,
        ease: 'none',
        onUpdate() { const at = this.progress() * (N - 1); paint(at); slide(at) },
        scrollTrigger: { trigger: root, start: 'top top', end: 'bottom bottom', scrub: 0.5, invalidateOnRefresh: true },
      })
      // Packs lean into the walk, then stand back up.
      const lean = gsap.quickTo(q('.day-pack .pack'), 'rotation', { duration: 0.5, ease: 'power3' })
      const st = ScrollTrigger.create({ trigger: root, start: 'top top', end: 'bottom bottom', onUpdate: (s) => lean(gsap.utils.clamp(-6, 6, s.getVelocity() / -350)) })
      const upright = () => lean(0)
      ScrollTrigger.addEventListener('scrollEnd', upright)
      jump.current = (i) => {
        const s = tween.scrollTrigger
        scrollTo({ top: s.start + ((s.end - s.start) * i) / (N - 1), behavior: 'smooth' })
      }
      return () => {
        root.classList.remove('live')
        ScrollTrigger.removeEventListener('scrollEnd', upright)
        st.kill()
      }
    }

    // Touch and reduced motion: a sideways strip you swipe. The clock and the light follow.
    const view = q('.day-view')[0]
    let raf = 0
    const read = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => paint(view.scrollLeft / panels[0].offsetWidth)) }
    view.addEventListener('scroll', read, { passive: true })
    jump.current = (i) => view.scrollTo({ left: i * panels[0].offsetWidth, behavior: calm ? 'auto' : 'smooth' })
    return () => { cancelAnimationFrame(raf); view.removeEventListener('scroll', read) }
  })

  return (
    <section className="day" id="day" ref={root} aria-labelledby="day-title">
      <div className="day-stage">
        <h2 className="sr" id="day-title">A day of snacks, from morning to midnight</h2>
        <div className="day-sky" aria-hidden="true"><span /></div>
        <div className="day-clock" ref={clock} aria-hidden="true"><b><span style={{ opacity: 0 }}>1</span><span>7</span></b><i>:</i><b>00</b><em>am</em></div>

        <div className="day-view">
          <div className="day-track">
            {day.map((d) => {
              const base = staticById[d.product]
              const live = byId(d.product)
              const p = live ? { ...base, ...live, pack: live.pack || base.pack } : base
              return (
                <article className="day-panel" key={d.product} aria-label={p.name} style={{ '--panel-ink': d.ink }}>
                  <p className="day-say"><span>{d.say[0]}</span> <span>{d.say[1]}</span></p>
                  {d.bits.map((b, n) => <Bit key={b} img={b} w={bitSize[b][0]} h={bitSize[b][1]} className={`db${n}`} />)}
                  <button type="button" className="day-pack" onClick={() => openSnack(p.id)} aria-label={`Explore ${p.name}`}>
                    <Pack product={p} sizes="(min-width: 900px) 38vw, 78vw" alt="" style={{ '--h': p.shelf }} />
                  </button>
                  <div className="day-card">
                    <p className="hand">{d.tell}</p>
                    <h3>{p.name}</h3>
                    <p className="day-cost"><Price product={p} /><Weight product={p} /></p>
                    <Buy product={p} />
                  </div>
                </article>
              )
            })}
          </div>
        </div>

        <div className="day-foot">
          <ol className="day-stops" aria-label="Jump to a time of day">
            {day.map((d, i) => <li key={d.at}><button type="button" onClick={() => jump.current?.(i)}>{label(clockAt(day, i))}</button></li>)}
          </ol>
          <p className="day-swipe hand" aria-hidden="true">swipe through the day <Icon name="right" size={16} /></p>
        </div>
      </div>
    </section>
  )
}
