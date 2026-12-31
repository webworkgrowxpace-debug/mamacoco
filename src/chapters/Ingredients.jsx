import { useState } from 'react'
import { gsap, useScene } from '../lib/motion'
import { ingredients } from '../data/story'
import { byId as staticById } from '../data/products'
import { useCatalog } from '../lib/catalogStore'
import { Fit } from '../ui/Fit'
import { Bit, Pack } from '../ui/Pack'
import { Icon } from '../ui/Icon'
import './ingredients.css'

/** Chapter 2: the ingredients float in, then lay themselves out and answer "what are you in?" */
export function Ingredients({ openSnack }) {
  const { byId } = useCatalog()
  const [picked, setPicked] = useState('oats')
  const item = ingredients.find((i) => i.id === picked)
  const snacks = item.in.filter((id) => byId(id)?.isActive !== false)

  const root = useScene((q, { desk, calm, root }) => {
    if (calm) return
    const k = desk ? 1 : 0.62
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: { trigger: root, start: 'top 70%', end: 'bottom bottom', scrub: 0.6, invalidateOnRefresh: true },
    })
    gsap.set(q('.ing-name'), { opacity: 0, y: 14 })
    gsap.set(q('.ing-answer'), { opacity: 0, yPercent: 40 })
    q('.ing .float').forEach((el, i) => {
      const [x, y, r, s] = ingredients[i].from
      tl.fromTo(el, {
        x: () => (x * innerWidth * k) / 100 + (innerWidth / 2 - mid(el).x) * 0.7,
        y: () => (y * innerHeight) / 100 + (innerHeight / 2 - mid(el).y) * 0.7 + innerHeight * 0.25,
        rotation: r * 1.6, scale: s * (desk ? 1.5 : 1.25),
      }, { x: 0, y: 0, rotation: 0, scale: 1, duration: 1.05 + (i % 5) * 0.06, ease: 'power2.inOut' }, 0)
    })
    function mid(el) {
      const b = el.parentElement
      let x = b.offsetWidth / 2, y = b.offsetHeight / 2, n = b
      while (n && !n.classList.contains('ing-stage')) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent }
      return { x, y }
    }
    tl.fromTo(q('.ing-title .t1'), { xPercent: -9 }, { xPercent: 0, duration: 1.1, ease: 'power1.out' }, 0)
      .fromTo(q('.ing-title .t2'), { xPercent: 9 }, { xPercent: 0, duration: 1.1, ease: 'power1.out' }, 0)
      .to(q('.ing-name'), { opacity: 1, y: 0, duration: 0.2, stagger: 0.025 }, 1.0)
      .to(q('.ing-answer'), { yPercent: 0, opacity: 1, duration: 0.25 }, 1.15)
      .to({}, { duration: 0.25 })
  })

  return (
    <section className="ingredients" ref={root} id="ingredients" aria-labelledby="ing-title">
      <div className="ing-stage">
        <div className="crumbs" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
        <h2 className="ing-title" id="ing-title">
          <span className="t1"><Fit>Good things</Fit></span>{' '}
          <span className="t2"><Fit>first</Fit></span>
        </h2>

        <div className="ing-row" role="group" aria-label="Pick an ingredient to see the snacks it is in">
          {ingredients.map((g) => (
            <button type="button" key={g.id} className={`ing ${g.id === picked ? 'on' : ''}`} aria-pressed={g.id === picked} onClick={() => setPicked(g.id)} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPicked(g.id) }}>
              <span className="float" style={{ '--s': g.size }}><Bit img={g.img} w={g.w} h={g.h} /></span>
              <span className="ing-name">{g.label}</span>
            </button>
          ))}
        </div>

        <div className="ing-answer" aria-live="polite">
          <p><b>{item.label}</b> {snacks.length > 1 ? 'went into these' : snacks.length ? 'went into this' : 'is not in a snack right now'}</p>
          <ul>
            {snacks.map((id) => (
              <li key={id}>
                <button type="button" onClick={() => openSnack(id)}>
                  <Pack product={staticById[id]} sizes="80px" alt="" />
                  <span>{staticById[id].name}</span>
                  <Icon name="right" size={16} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
