import { gsap, useScene } from '../lib/motion'
import { calendar } from '../data/story'
import './making.css'

const week = ['ഞാ', 'തി', 'ചൊ', 'ബു', 'വ്യാ', 'വെ', 'ശ']

function Leaf({ page, i }) {
  return (
    <article className="leaf" style={{ zIndex: calendar.length - i }}>
      <div className="leaf-photo">
        <img
          src={`/img/scenes/${page.scene}-sm.webp`}
          srcSet={`/img/scenes/${page.scene}-sm.webp 640w, /img/scenes/${page.scene}.webp 1122w`}
          sizes="(min-width: 900px) 70vw, 140vw"
          width="1122" height="1402" alt="" loading="lazy" decoding="async"
          style={{ objectPosition: page.crop, transformOrigin: page.crop, transform: `scale(${page.zoom})` }}
        />
      </div>
      <div className="leaf-grid" aria-hidden="true">
        {week.map((d, n) => <b key={d} lang="ml" className={n === 0 ? 'sun' : ''}>{d}</b>)}
        {Array.from({ length: 30 }, (_, n) => (
          <span key={n} className={`${n % 7 === 0 ? 'sun' : ''} ${n + 1 === page.day ? 'ringed' : ''}`}>
            {n + 1}
            {n + 1 === page.day && <svg viewBox="0 0 100 70" preserveAspectRatio="none"><path className="pen" pathLength="1" d="M72 10C40-2 6 12 6 36c0 22 34 32 62 24 24-7 32-30 16-44C70 4 46 4 30 12" /></svg>}
          </span>
        ))}
      </div>
      <p className="leaf-hand hand">{page.scribble}</p>
    </article>
  )
}

/** Chapter 3: the kitchen wall calendar. Scroll tears through the month, page by page. */
export function Making() {
  const root = useScene((q, { desk, calm, root }) => {
    if (calm) return
    const leaves = q('.leaf')
    const says = q('.say')
    root.classList.add('live')
    gsap.set(leaves, { transformPerspective: 1600, transformOrigin: '50% 0%' })
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: { trigger: root, start: 'top top', end: 'bottom bottom', scrub: 0.45 },
    })
    const pens = q('.leaf .pen')
    tl.fromTo(pens[0], { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.3 }, 0.05)
    leaves.forEach((leaf, i) => {
      if (i === leaves.length - 1) return
      const at = 0.55 + i
      // The page lifts from the bottom edge and goes over the top of the nail.
      tl.to(leaf, { rotationX: desk ? 150 : 140, y: -30, duration: 0.5, ease: 'power1.inOut' }, at)
        .to(leaf, { opacity: 0, duration: 0.12 }, at + 0.36)
        .fromTo(leaves[i + 1], { filter: 'brightness(.62)' }, { filter: 'brightness(1)', duration: 0.4 }, at + 0.05)
        .to(says[i], { yPercent: -60, opacity: 0, duration: 0.22, ease: 'power1.in' }, at)
        .fromTo(says[i + 1], { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.28, ease: 'power2.out' }, at + 0.24)
        .fromTo(pens[i + 1], { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.3 }, at + 0.5)
    })
    tl.to({}, { duration: 0.35 })
    return () => root.classList.remove('live')
  })

  return (
    <section className="making" ref={root} id="making" aria-labelledby="making-title">
      <div className="making-stage">
        <h2 className="sr" id="making-title">From oats to empty jar</h2>
        <div className="wall" lang="ml" aria-hidden="true">അടുക്കള</div>
        <div className="says">
          {calendar.map((p) => (
            <p className="say" key={p.day}>{p.title.map((l) => <span key={l}>{l} </span>)}</p>
          ))}
        </div>
        <div className="hang">
          <span className="nail" aria-hidden="true" />
          <div className="binding" aria-hidden="true" lang="ml">അമ്മയുടെ അടുക്കള</div>
          <div className="leaves">
            {calendar.map((p, i) => <Leaf key={p.day} page={p} i={i} />)}
          </div>
        </div>
      </div>
    </section>
  )
}
