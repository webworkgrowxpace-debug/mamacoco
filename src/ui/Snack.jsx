import { useEffect, useRef, useState } from 'react'
import { byId, categoryLabel, products, sizesOf } from '../data/products'
import { site } from '../data/site'
import { ingredients, seven } from '../data/story'
import { gsap, isCalm } from '../lib/motion'
import { askAboutUrl, rupees } from '../lib/order'
import { useCart } from '../lib/cart'
import { Sheet } from './Sheet'
import { Pack, Bit } from './Pack'
import { Buy } from './Buy'
import { Fit } from './Fit'
import { Note } from './Note'
import { EggMark, Icon, VegMark } from './Icon'

/** Full product view: the pack in its own colour world, tilting under the pointer. */
export function Snack({ id, open, close }) {
  const product = id ? byId[id] : null
  return (
    <Sheet open={!!product} onClose={close} className="snack" label={product?.name ?? 'Snack'}>
      {product && <SnackBody key={product.id} product={product} open={open} close={close} />}
    </Sheet>
  )
}

// Only what the name, the pack line or the catalogue's ingredient list says.
const tasteOf = (id) => (id === 'signature-7' ? seven : ingredients.filter((i) => i.in.includes(id) || i.also?.includes(id)).map((i) => ({ ...i, name: i.label })))

function SnackBody({ product, open, close }) {
  const stage = useRef(null)
  const sizes = sizesOf(product)
  const [size, setSize] = useState(product) // the same snack in another pack
  const tiny = size.pack !== product.pack && size.pack.w < 500 // a low-resolution photo of this size
  const { setOpen, count, landed, pulse } = useCart()
  const taste = tasteOf(product.id)
  const at = products.indexOf(product)
  const next = products[(at + 1) % products.length]
  const prev = products[(at - 1 + products.length) % products.length]

  useEffect(() => {
    const el = stage.current
    el.closest('dialog').scrollTop = 0
    if (isCalm()) return
    const pack = el.querySelector('.snack-pack')
    const bits = el.querySelectorAll('.bit')
    const ctx = gsap.context(() => {
      gsap.from(pack, { yPercent: 26, rotation: -7, scale: 0.86, duration: 0.9, ease: 'expo.out' })
      gsap.from(bits, { x: (i) => [160, -160, 120][i], y: (i) => [80, 60, -90][i], scale: 0.2, rotation: 120, duration: 1.1, ease: 'expo.out', stagger: 0.05, delay: 0.08 })
    }, el)
    const rx = gsap.quickTo(pack, 'rotationX', { duration: 0.6, ease: 'power3' })
    const ry = gsap.quickTo(pack, 'rotationY', { duration: 0.6, ease: 'power3' })
    const move = (e) => {
      const r = el.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width - 0.5
      const y = (e.clientY - r.top) / r.height - 0.5
      ry(x * 24); rx(y * -14)
      bits.forEach((b, i) => gsap.to(b, { xPercent: x * -(30 + i * 26), yPercent: y * -(24 + i * 20), duration: 0.8, ease: 'power3', overwrite: 'auto' }))
    }
    const rest = () => { rx(0); ry(0) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', rest)
    return () => { ctx.revert(); el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', rest) }
  }, [])

  return (
    <div className="snack-grid" style={{ '--ground': product.ground, '--ink': product.ink }}>
      <div className="snack-stage" ref={stage}>
        <p className="snack-big" aria-hidden="true">{product.big.map((l) => <span key={l}><Fit>{l}</Fit></span>)}</p>
        <div className={tiny ? 'snack-pack small' : 'snack-pack'} style={{ '--real': `${size.pack.w}px` }}><Pack product={size} sizes="(min-width: 900px) 46vw, 86vw" eager /></div>
        {product.bits.map((b, i) => <Bit key={b} img={b} className={`b${i}`} eager />)}
        <Note className="snack-note" arrow="swoop">{product.note}</Note>
      </div>

      <div className="snack-info">
        <button type="button" className="round snack-close" onClick={close} aria-label="Close"><Icon name="close" /></button>
        <h2>{product.name}</h2>
        <p className="snack-line">{product.line}</p>
        <dl>
          <div>
            <dt>Pack</dt>
            <dd>{sizes.length > 1
              ? <span className="sizes" role="group" aria-label="Pack size">{sizes.map((s) => <button type="button" key={s.id} aria-pressed={s === size} onClick={() => setSize(s)}>{s.weight}</button>)}</span>
              : product.weight}</dd>
          </div>
          <div><dt>Price</dt><dd aria-live="polite">{size.price ? rupees(size.price) : 'On WhatsApp'}</dd></div>
          <div><dt>Shelf</dt><dd>{categoryLabel(product.category)}</dd></div>
        </dl>
        <div className="snack-act">
          <Buy key={size.id} product={size} className="big" />
          {count > 0 && <button type="button" className="btn line" data-box onClick={() => { close(); setOpen(true) }}><span>See your {site.box}</span><b key={pulse?.n ?? 0} className={pulse ? 'tally bump' : 'tally'}>{landed}</b></button>}
        </div>
        {taste.length > 0 && (
          <div className="snack-taste">
            <h3>You’ll taste</h3>
            <ul>{taste.map((t) => <li key={t.name}><Bit img={t.img} w={t.w} h={t.h} />{t.name}</li>)}</ul>
          </div>
        )}
        {product.veg && <VegMark />}
        {product.egg && <EggMark />}
        {product.made && <p className="snack-made"><b>Ingredients</b> {product.made}.</p>}
        <p className="fine">{product.made ? 'Allergens and storage' : 'Ingredients, allergens and storage'} are printed on the label. <a href={askAboutUrl(product)} target="_blank" rel="noreferrer">Ask us anything on WhatsApp</a>.</p>
        <div className="snack-turn">
          <button type="button" onClick={() => open(prev.id)}><Icon name="left" size={18} /><Pack product={prev} sizes="48px" alt="" /><span>{prev.name}</span></button>
          <button type="button" onClick={() => open(next.id)}><span>{next.name}</span><Pack product={next} sizes="48px" alt="" /><Icon name="right" size={18} /></button>
        </div>
      </div>
    </div>
  )
}
