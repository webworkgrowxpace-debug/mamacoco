import { useEffect, useMemo, useRef, useState } from 'react'
import { byId as staticById, categoryLabel, products, sizesOf } from '../data/products'
import { site } from '../data/site'
import { ingredients, seven } from '../data/story'
import { useCatalog } from '../lib/catalogStore'
import { gsap, isCalm } from '../lib/motion'
import { askAboutUrl, rupees } from '../lib/order'
import { buildSnackWhatsAppShareUrl, copyText, shareSnack, snackShareUrl } from '../lib/share'
import { useCart } from '../lib/cart'
import { Sheet } from './Sheet'
import { Pack, Bit } from './Pack'
import { Buy } from './Buy'
import { Fit } from './Fit'
import { Note } from './Note'
import { EggMark, Icon, VegMark } from './Icon'
import { ProductReviews } from './ProductReviews'

/** Full product view: the pack in its own colour world, tilting under the pointer. */
export function Snack({ id, focusReviews = false, open, close }) {
  const { byId } = useCatalog()
  const base = id ? staticById[id] : null
  const live = id ? byId(id) : null
  const product = base && live?.isActive !== false ? { ...base, ...(live || {}), pack: live?.pack || base.pack } : null
  return (
    <Sheet open={!!product} onClose={close} className="snack" label={product?.name ?? 'Snack'}>
      {product && <SnackBody key={product.id} product={product} baseProduct={base} focusReviews={focusReviews} open={open} close={close} />}
    </Sheet>
  )
}

// Only what the name, the pack line or the catalogue's ingredient list says.
const tasteOf = (id) => (id === 'signature-7' ? seven : ingredients.filter((i) => i.in.includes(id) || i.also?.includes(id)).map((i) => ({ ...i, name: i.label })))

/** Allergens, storage and nutrition of the chosen size, from data/labels.js. */
function LabelFacts({ item }) {
  const lines = [['Allergens', item.allergens && `Contains: ${item.allergens}`], ['How to use', item.howTo], ['Storage', item.storage], ['Best before', item.bestBefore]].filter(([, text]) => text)
  return (
    <>
      {lines.map(([term, text]) => <p className="snack-made" key={term}><b>{term}</b> {text.replace(/\.$/, '')}.</p>)}
      {item.claims && <p className="snack-made"><b>On the label</b> {item.claims.join(' · ')}</p>}
      {item.nutrition && (
        <details className="snack-facts">
          <summary>Nutrition, per {item.nutrition.per}</summary>
          <table>
            <tbody>{item.nutrition.rows.map(([name, amount]) => <tr key={name}><th scope="row">{name}</th><td>{amount}</td></tr>)}</tbody>
          </table>
        </details>
      )}
      {item.label && <a className="snack-label" href={`/img/labels/${item.label}.webp`} target="_blank" rel="noreferrer">View the printed label <Icon name="out" size={14} /></a>}
    </>
  )
}

function SnackBody({ product, baseProduct, focusReviews, open, close }) {
  const { byId } = useCatalog()
  const stage = useRef(null)
  const [copied, setCopied] = useState(false)
  const sizes = useMemo(
    () => sizesOf(baseProduct).map((s) => {
      const live = byId(s.id)
      return live ? { ...s, ...live, pack: live.pack || s.pack } : s
    }).filter((s) => s.isActive !== false),
    [baseProduct, byId],
  )
  const [sizeId, setSizeId] = useState(product.id) // the same snack in another pack
  const size = sizes.find((s) => s.id === sizeId) || sizes[0]
  const tiny = size.pack !== product.pack && size.pack.w < 500 // a low-resolution photo of this size
  const { setOpen, count, landed, pulse } = useCart()
  const taste = tasteOf(product.id)
  const shown = products.filter((p) => byId(p.id)?.isActive !== false)
  const at = shown.findIndex((p) => p.id === baseProduct.id)
  const next = shown[(at + 1) % shown.length]
  const prev = shown[(at - 1 + shown.length) % shown.length]

  const waShareUrl = buildSnackWhatsAppShareUrl(product, size, sizes)

  const copyShareLink = async () => {
    await copyText(snackShareUrl(baseProduct))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2400)
  }

  const handleNativeShare = async () => {
    const res = await shareSnack(product, baseProduct, size, sizes)
    if (res.mode === 'copied') {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2400)
    }
  }

  useEffect(() => {
    if (!focusReviews) return
    const timer = window.setTimeout(() => {
      const sheetEl = stage.current?.closest('.sheet')
      const target = sheetEl?.querySelector('#reviews')
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 180)
    return () => window.clearTimeout(timer)
  }, [focusReviews])

  useEffect(() => {
    const el = stage.current
    const sheetEl = el.closest('.sheet')
    if (sheetEl) sheetEl.scrollTop = 0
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
              ? <span className="sizes" role="group" aria-label="Pack size">{sizes.map((s) => <button type="button" key={s.id} className={s.inStock === false ? 'is-oos' : ''} aria-pressed={s.id === size.id} onClick={() => setSizeId(s.id)}>{s.weight}</button>)}</span>
              : product.weight}</dd>
          </div>
          <div>
            <dt>Price</dt>
            <dd aria-live="polite">
              {size.price ? rupees(size.price) : 'On WhatsApp'}
              {size.inStock === false && <span className="mc-pill mc-pill-oos snack-oos-pill">Out of stock</span>}
            </dd>
          </div>
          <div><dt>Shelf</dt><dd>{categoryLabel(product.category)}</dd></div>
        </dl>
        <div className="snack-act">
          <Buy key={size.id} product={size} className="big" />
          {count > 0 && <button type="button" className="btn line" data-box onClick={() => { close(); setOpen(true) }}><span>See your {site.box}</span><b key={pulse?.n ?? 0} className={pulse ? 'tally bump' : 'tally'}>{landed}</b></button>}
        </div>
        <div className="snack-share" role="group" aria-label="Share this snack">
          <span className="snack-share-label">Share</span>
          <button type="button" className="mc-share-btn" onClick={handleNativeShare}>
            <Icon name="share" size={15} />
            <span>Share snack</span>
          </button>
          <a className="mc-share-btn mc-share-btn-wa" href={waShareUrl} target="_blank" rel="noreferrer">
            <span>WhatsApp</span>
          </a>
          <button type="button" className={`mc-share-btn ${copied ? 'is-copied' : ''}`} onClick={copyShareLink}>
            <Icon name={copied ? 'check' : 'copy'} size={15} />
            <span>{copied ? 'Link copied!' : 'Copy link'}</span>
          </button>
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
        <LabelFacts item={size} />
        <p className="fine">{!size.allergens && `${product.made ? 'Allergens and storage' : 'Ingredients, allergens and storage'} are printed on the label. `}<a href={askAboutUrl(product)} target="_blank" rel="noreferrer">Ask us anything on WhatsApp</a>.</p>
        <ProductReviews key={product.id} product={baseProduct} onClose={close} />
        <div className="snack-turn">
          <button type="button" onClick={() => open(prev.id)}><Icon name="left" size={18} /><Pack product={prev} sizes="48px" alt="" /><span>{prev.name}</span></button>
          <button type="button" onClick={() => open(next.id)}><span>{next.name}</span><Pack product={next} sizes="48px" alt="" /><Icon name="right" size={18} /></button>
        </div>
      </div>
    </div>
  )
}
