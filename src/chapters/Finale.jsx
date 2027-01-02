import { gsap, goTo, useScene } from '../lib/motion'
import { policies, site } from '../data/site'
import { useCart } from '../lib/cart'
import { useCatalog } from '../lib/catalogStore'
import { rupees, whatsappUrl } from '../lib/order'
import { Link } from '../lib/router'
import { Fit } from '../ui/Fit'
import { Credit } from '../ui/Credit'
import { Bit, Mama } from '../ui/Pack'
import { Icon } from '../ui/Icon'
import './finale.css'

/** The last word, and the footer. */
export function Finale() {
  const { byId } = useCatalog()
  const { count, total, setOpen } = useCart()
  const root = useScene((q, { calm, root }) => {
    if (calm) return
    gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root, start: 'top 85%', end: 'top 5%', scrub: 0.5 } })
      .from(q('.l1'), { xPercent: -24 }, 0)
      .from(q('.l2'), { xPercent: 24 }, 0)
      .from(q('.last .mama'), { yPercent: 60 }, 0)
      .from(q('.last .bit'), { y: -300, rotation: -140, stagger: 0.05 }, 0)
  })
  const follow = (e) => { e.preventDefault(); goTo(e.currentTarget.getAttribute('href')) }

  return (
    <footer className="finale" ref={root}>
      <div className="last">
        <p className="last-words">
          <span className="l1"><Fit>Eat one</Fit></span>{' '}
          <span className="l2"><Fit>more.</Fit></span>
        </p>
        <Mama />
        <Bit img="cookie-mini-b" w={297} h={228} className="lb0" />
        <Bit img="almond-a" w={248} h={224} className="lb1" />
        <Bit img="hazel-c" w={273} h={249} className="lb2" />
      </div>
      <button type="button" className="last-go" onClick={() => (count ? setOpen(true) : goTo('#pantry'))}>
        <span>{count ? `Open your ${site.box}` : `Fill your ${site.box}`}</span>
        {count > 0 && <b>{rupees(total)}</b>}
        <Icon name="right" size={44} />
      </button>
      <div className="foot">
        <span className="foot-mark" role="img" aria-label="Mama Coco, homemade with love" />
        <address>{site.address.map((l) => <span key={l}>{l}</span>)}<a href={`tel:+${site.whatsapp}`}>Call {site.phone}</a></address>
        <ul>
          <li><Link to="/shop">Shop all snacks</Link></li>
          <li><a href="#pantry" onClick={follow}>The pantry</a></li>
          {byId('signature-7')?.isActive !== false && <li><a href="#seven" onClick={follow}>Signature 7</a></li>}
          <li><a href="#hamper" onClick={follow}>Gift hamper</a></li>
        </ul>
        <a className="btn" href={whatsappUrl('Hello Mama Coco!')} target="_blank" rel="noreferrer"><span>Say hello on WhatsApp</span><Icon name="out" size={16} /></a>
        <nav className="policy-links" aria-label="Help and policies">{policies.map((p) => <Link key={p.to} to={p.to}>{p.label}</Link>)}</nav>
        <p className="foot-end">
          <span>© {new Date().getFullYear()} {site.address[0]}</span>
          <span lang="ml">സ്നേഹത്തോടെ, അമ്മ</span>
          <a href="#top" onClick={follow}>Back to the top</a>
        </p>
        <Credit />
      </div>
    </footer>
  )
}
