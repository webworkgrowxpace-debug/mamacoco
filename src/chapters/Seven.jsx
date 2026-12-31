import { useEffect, useMemo, useState } from 'react'
import { gsap, settle, useScene } from '../lib/motion'
import { seven } from '../data/story'
import { byId as staticById, sizesOf } from '../data/products'
import { useCatalog } from '../lib/catalogStore'
import { rupees } from '../lib/order'
import { Bit, Pack } from '../ui/Pack'
import { Buy } from '../ui/Buy'
import './seven.css'

const staticJars = sizesOf(staticById['signature-7'])

export function Seven({ openSnack }) {
  const { byId } = useCatalog()
  const gone = byId('signature-7')?.isActive === false
  useEffect(settle, [gone])
  return gone ? null : <Bowl openSnack={openSnack} />
}

/** Chapter 5: the numeral counts to seven as each ingredient lands in the bowl. */
function Bowl({ openSnack }) {
  const { byId } = useCatalog()
  const jars = useMemo(
    () => staticJars.map((j) => {
      const live = byId(j.id)
      return live ? { ...j, ...live, pack: live.pack || j.pack } : j
    }).filter((j) => j.isActive !== false),
    [byId],
  )
  const [sizeId, setSizeId] = useState(staticJars[0].id)
  const size = jars.find((j) => j.id === sizeId) || jars[0]
  const [lit, setLit] = useState(7)

  const root = useScene((q, { desk, calm, root }) => {
    if (calm) { setLit(7); return }
    root.classList.add('live')
    setLit(1)
    let shown = 1
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: root, start: 'top 45%', end: 'bottom bottom', scrub: 0.4, invalidateOnRefresh: true,
      },
      onUpdate() {
        const t = this.time()
        const n = gsap.utils.clamp(1, 7, 1 + Math.floor((t - 1.9) / 0.95 + 1))
        if (n !== shown) { shown = n; setLit(n) }
      },
    })
    const bowl = q('.seven-bowl')[0]
    q('.drop').forEach((el, i) => {
      const at = i * 0.95
      const aside = (i % 2 ? 1 : -1) * (desk ? 240 : 90) * (0.6 + (i % 3) * 0.3)
      tl.fromTo(el, { x: aside, y: () => -innerHeight * 0.8, rotation: aside, scale: desk ? 1.35 : 1, opacity: 1 },
        { x: aside * 0.16, y: 0, rotation: 0, scale: desk ? 0.42 : 0.36, duration: 1.1, ease: 'power2.in' }, at)
        .to(el, { opacity: 0, duration: 0.06 }, at + 1.06)
        .to(bowl, { y: 9, duration: 0.1, yoyo: true, repeat: 1 }, at + 1.06)
    })
    tl.fromTo(q('.seven-jar'), { yPercent: 14, rotation: -7 }, { yPercent: 0, rotation: 3, duration: 7.6 }, 0)
    tl.to({}, { duration: 0.6 })
    return () => root.classList.remove('live')
  })

  return (
    <section className="seven" id="seven" ref={root} aria-labelledby="seven-title">
      <div className="seven-stage">
        <p className="seven-num" aria-hidden="true"><span key={lit}>{lit}</span></p>

        <div className="seven-scene">
          <button type="button" className={`seven-jar ${size.of ? 'small' : ''}`} onClick={() => openSnack('signature-7')} aria-label="Explore Signature 7 Mix">
            <Pack key={size.id} product={size} sizes={size.of ? '328px' : '(min-width: 900px) 26vw, 44vw'} alt="" />
          </button>
          <div className="seven-bowl"><Bit img="mix-bowl" w={424} h={261} /></div>
          {seven.map((s) => <span className="drop" key={s.name} aria-hidden="true"><Bit img={s.img} w={s.w} h={s.h} /></span>)}
        </div>

        <div className="seven-text">
          <h2 id="seven-title">Signature 7</h2>
          <ol>
            {seven.map((s, i) => <li key={s.name} className={i < lit ? 'in' : ''}>{s.name}</li>)}
          </ol>
          <p className={`seven-one hand ${lit === 7 ? 'in' : ''}`}>One signature mix.</p>
          <div className="seven-buy">
            <div className="sizes" role="group" aria-label="Pack size">
              {jars.map((j) => <button type="button" key={j.id} aria-pressed={size.id === j.id} onClick={() => setSizeId(j.id)}>{j.weight}</button>)}
            </div>
            <b className="seven-price">{rupees(size.price)}</b>
            <Buy key={size.id} product={size} />
          </div>
        </div>
      </div>
    </section>
  )
}
