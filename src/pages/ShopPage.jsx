import { useEffect, useMemo, useRef, useState } from 'react'
import { categories, products } from '../data/products'
import { policies, site } from '../data/site'
import { bitSize } from '../data/story'
import { useCart } from '../lib/cart'
import { useCatalog } from '../lib/catalogStore'
import { goTo, gsap, isCalm } from '../lib/motion'
import { rupees, whatsappUrl } from '../lib/order'
import { Link, navigate } from '../lib/router'
import { Buy, Price } from '../ui/Buy'
import { Credit } from '../ui/Credit'
import { Fit } from '../ui/Fit'
import { EggMark, Icon } from '../ui/Icon'
import { Note } from '../ui/Note'
import { Bit, Mama, Pack } from '../ui/Pack'
import './shop.css'

const shelfMeta = {
  cookies: {
    num: '01',
    note: 'top shelf. nice try.',
    blurb: 'Whole wheat & oats, baked crisp with palm jaggery.',
  },
  biscuits: {
    num: '02',
    note: 'next to the chai tin',
    blurb: 'Earthy ragi snaps and spiced Kerala masala biscuits.',
  },
  choco: {
    num: '03',
    note: 'usually hidden behind the rice',
    blurb: 'Butter cookies, nut-loaded balls and pocket confections.',
  },
  bars: {
    num: '04',
    note: 'for pockets and school bags',
    blurb: 'Nutella oats and makhana granola, packed to carry.',
  },
  mixes: {
    num: '05',
    note: 'one spoon, then one more',
    blurb: 'Roasted seeds, nuts, rose petals, protein jars and homemade ghee.',
  },
}

const HERO_PACKS = [
  { id: 'mini-oats-cookies', cls: 'hp-oats' },
  { id: 'signature-7', cls: 'hp-seven' },
  { id: 'nutella-oats-bar', cls: 'hp-bar' },
]

function ShopVegDot() {
  return (
    <span className="shop-diet shop-diet-veg" title="Vegetarian">
      <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
        <rect x="1.5" y="1.5" width="17" height="17" fill="#fff" stroke="#12803c" strokeWidth="2.4" />
        <circle cx="10" cy="10" r="4.6" fill="#12803c" />
      </svg>
      <span>Veg</span>
    </span>
  )
}

function ShopCard({ product, variants, openSnack }) {
  const defaultVariant = variants.find((v) => v.inStock !== false) || variants[0] || product
  const [selectedId, setSelectedId] = useState(defaultVariant.id)
  const active = useMemo(
    () => variants.find((v) => v.id === selectedId) || variants[0] || product,
    [variants, selectedId, product],
  )

  const bitName = product.bits?.[0]
  const bitDims = bitName ? bitSize[bitName] : null
  const outOfStock = active.inStock === false
  const hasVariants = variants.length > 1

  return (
    <article
      className={`shop-card ${outOfStock ? 'is-oos' : ''}`}
      style={{ '--card-ground': product.ground, '--card-ink': product.ink }}
    >
      <div className="shop-card-stage">
        <div className="shop-card-badges">
          {product.egg ? (
            <span className="shop-diet shop-diet-egg">
              <EggMark short />
            </span>
          ) : product.veg ? (
            <ShopVegDot />
          ) : <span />}

          <span className={`shop-weight-tag ${outOfStock ? 'is-oos' : ''}`}>
            {outOfStock ? 'Out of stock' : active.weight}
          </span>
        </div>

        <button
          type="button"
          className="shop-card-pack"
          onClick={() => openSnack(product.id)}
          aria-label={`Explore ${product.name}`}
        >
          <span className="shop-card-watermark" aria-hidden="true">
            {product.big?.[0] || product.name}
          </span>
          {bitName && bitDims && (
            <Bit
              img={bitName}
              w={bitDims[0]}
              h={bitDims[1]}
              className="shop-card-bit"
            />
          )}
          <Pack
            product={active}
            sizes="(min-width: 1100px) 22vw, (min-width: 700px) 36vw, 72vw"
            eager
          />
          <span className="shop-card-peek" aria-hidden="true">
            Quick view
          </span>
        </button>

        {product.note && (
          <p className="shop-card-note hand" aria-hidden="true">
            {product.note}
          </p>
        )}
      </div>

      <div className="shop-card-body">
        <div className="shop-card-top">
          <button
            type="button"
            className="shop-card-name"
            onClick={() => openSnack(product.id)}
          >
            <h3>{product.name}</h3>
          </button>
          <p className="shop-card-line">{product.line}</p>
        </div>

        {hasVariants && (
          <div className="shop-card-sizes" role="group" aria-label={`Pack sizes for ${product.name}`}>
            {variants.map((v) => {
              const vOos = v.inStock === false
              return (
                <button
                  type="button"
                  key={v.id}
                  className={vOos ? 'is-oos' : ''}
                  aria-pressed={v.id === active.id}
                  onClick={() => setSelectedId(v.id)}
                >
                  <span>{v.weight}</span>
                  {vOos ? <small>Out</small> : v.price ? <small>{rupees(v.price)}</small> : null}
                </button>
              )
            })}
          </div>
        )}

        <div className="shop-card-foot">
          <div className="shop-card-price">
            <Price product={active} />
            <span className="shop-card-sub">
              {active.weight}
              {product.egg ? ' · Contains eggs' : ''}
            </span>
          </div>

          <div className="shop-card-cta">
            {outOfStock ? (
              <span className="btn shop-oos-btn" aria-disabled="true">
                Sold out
              </span>
            ) : (
              <Buy key={active.id} product={active} label="Add" />
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

export function ShopPage({ openSnack }) {
  const { byId } = useCatalog()
  const { count, landed, total, setOpen } = useCart()
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const [vegOnly, setVegOnly] = useState(false)
  const [sortBy, setSortBy] = useState('shelf')
  const heroRef = useRef(null)
  const catalogRef = useRef(null)

  // Resolve every product + its size variants through the live catalog store
  const catalogItems = useMemo(() => {
    return products
      .map((base) => {
        const liveBase = byId(base.id) || base
        const mergedBase = {
          ...base,
          ...liveBase,
          pack: liveBase.pack || base.pack,
          ground: base.ground,
          ink: base.ink,
          bits: base.bits,
          big: base.big,
          note: base.note,
          line: base.line,
          made: base.made,
        }
        const extraSizes = (base.sizes ?? [])
          .map((s) => {
            const liveSize = byId(s.id) || s
            return {
              ...mergedBase,
              ...s,
              ...liveSize,
              sizes: undefined,
              of: base.id,
              pack: liveSize.pack || s.pack || mergedBase.pack,
            }
          })
          .filter((s) => s.isActive !== false)

        return {
          product: mergedBase,
          variants: [mergedBase, ...extraSizes],
        }
      })
      .filter(({ product }) => product.isActive !== false)
  }, [byId])

  const countsByCategory = useMemo(() => {
    const map = { all: catalogItems.length }
    for (const c of categories) map[c.id] = 0
    for (const item of catalogItems) {
      map[item.product.category] = (map[item.product.category] || 0) + 1
    }
    return map
  }, [catalogItems])

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = catalogItems.filter(({ product, variants }) => {
      if (category !== 'all' && product.category !== category) return false
      if (vegOnly && product.egg) return false
      if (vegOnly && !product.veg) return false
      if (!q) return true
      const hay = [
        product.name,
        product.line,
        product.made,
        product.note,
        product.category,
        ...variants.map((v) => v.weight),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })

    if (sortBy === 'price-asc') {
      return [...list].sort((a, b) => {
        const pa = Math.min(...a.variants.map((v) => v.price ?? Infinity))
        const pb = Math.min(...b.variants.map((v) => v.price ?? Infinity))
        return pa - pb
      })
    }
    if (sortBy === 'price-desc') {
      return [...list].sort((a, b) => {
        const pa = Math.max(...a.variants.map((v) => v.price ?? -1))
        const pb = Math.max(...b.variants.map((v) => v.price ?? -1))
        return pb - pa
      })
    }
    return list
  }, [catalogItems, category, query, vegOnly, sortBy])

  const isFlatMode = Boolean(query.trim()) || sortBy !== 'shelf'

  const sections = useMemo(() => {
    if (isFlatMode) return []
    const visibleCategories = category === 'all'
      ? categories
      : categories.filter((c) => c.id === category)

    return visibleCategories
      .map((c) => ({
        ...c,
        ...shelfMeta[c.id],
        items: filteredItems.filter((entry) => entry.product.category === c.id),
      }))
      .filter((section) => section.items.length > 0)
  }, [isFlatMode, category, filteredItems])

  const heroProducts = useMemo(
    () => HERO_PACKS.map((hp) => ({
      ...hp,
      product: byId(hp.id) || products.find((p) => p.id === hp.id),
    })).filter((hp) => hp.product && hp.product.isActive !== false),
    [byId],
  )

  const hasActiveFilters = category !== 'all' || Boolean(query.trim()) || vegOnly || sortBy !== 'shelf'

  const resetFilters = () => {
    setCategory('all')
    setQuery('')
    setVegOnly(false)
    setSortBy('shelf')
  }

  const goHomeSection = (hash) => {
    navigate('/')
    setTimeout(() => goTo(hash), 90)
  }

  // Playful entrance for hero still-life (respects reduced motion)
  useEffect(() => {
    if (isCalm() || !heroRef.current) return
    const ctx = gsap.context(() => {
      gsap.from('.shop-hero-pack', {
        y: 44,
        opacity: 0,
        rotation: (i) => (i % 2 ? 7 : -7),
        duration: 0.85,
        ease: 'expo.out',
        stagger: 0.08,
        clearProps: 'transform,opacity',
      })
      gsap.from('.shop-hero-bit', {
        scale: 0.4,
        opacity: 0,
        rotation: 80,
        duration: 0.9,
        ease: 'expo.out',
        stagger: 0.07,
        delay: 0.14,
        clearProps: 'transform,opacity',
      })
    }, heroRef)
    return () => ctx.revert()
  }, [])

  return (
    <div className="shop-page">
      {/* Editorial Hero Masthead */}
      <section className="shop-hero" ref={heroRef} aria-labelledby="shop-title">
        <div className="shop-hero-inner">
          <div className="shop-hero-copy">
            <div className="shop-eyebrow">
              <span className="shop-eyebrow-tag">Chelamattom Home Kitchen</span>
              <span className="shop-eyebrow-ml" lang="ml">സ്നേഹത്തോടെ</span>
            </div>

            <h1 id="shop-title" className="shop-hero-title">
              <Fit>The Shop</Fit>
            </h1>

            <div className="shop-hero-subrow">
              <p className="shop-hero-lead">
                Small-batch cookies, biscuits, choco treats, bars and seed mixes — handmade in Kerala and packed fresh into your {site.box}.
              </p>
              <Note className="shop-hero-note" arrow="swoop">
                tap any pack to peek inside
              </Note>
            </div>

            <div className="shop-hero-facts" aria-label="Pantry highlights">
              <span><b>{catalogItems.length}</b> homemade snacks</span>
              <span><b>{categories.length}</b> pantry shelves</span>
              <button
                type="button"
                className="shop-hero-hamper-link"
                onClick={() => goHomeSection('#hamper')}
              >
                <span>Packing a gift hamper?</span>
                <Icon name="right" size={16} />
              </button>
            </div>
          </div>

          <div className="shop-hero-art" aria-hidden="true">
            <div className="shop-hero-stage">
              <Bit img="almond-a" w={bitSize['almond-a'][0]} h={bitSize['almond-a'][1]} className="shop-hero-bit hb1" eager />
              <Bit img="choc-chunk" w={bitSize['choc-chunk'][0]} h={bitSize['choc-chunk'][1]} className="shop-hero-bit hb2" eager />
              <Bit img="cookie-mini-b" w={bitSize['cookie-mini-b'][0]} h={bitSize['cookie-mini-b'][1]} className="shop-hero-bit hb3" eager />

              {heroProducts.map(({ id, cls, product }) => (
                <button
                  key={id}
                  type="button"
                  tabIndex={-1}
                  className={`shop-hero-pack ${cls}`}
                  onClick={() => openSnack(id)}
                >
                  <Pack product={product} sizes="220px" eager alt="" />
                </button>
              ))}

              <div className="shop-hero-mama">
                <Mama small eager />
              </div>
            </div>
          </div>
        </div>
        <div className="shop-kasavu" aria-hidden="true" />
      </section>

      {/* Filter, Search & Sort Deck */}
      <section className="shop-controls" aria-label="Filter and search snacks">
        <div className="shop-controls-inner">
          <div className="shop-tabs" role="group" aria-label="Filter by shelf">
            <button
              type="button"
              aria-pressed={category === 'all'}
              onClick={() => setCategory('all')}
            >
              <span>Everything</span>
              <b>{countsByCategory.all}</b>
            </button>
            {categories.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-pressed={category === item.id}
                onClick={() => setCategory(item.id)}
              >
                <span>{item.label}</span>
                <b>{countsByCategory[item.id] ?? 0}</b>
              </button>
            ))}
          </div>

          <div className="shop-tools">
            <label className="shop-search">
              <span className="sr">Search snacks or ingredients</span>
              <svg className="shop-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4.2-4.2" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ragi, oats, jaggery, almonds…"
              />
              {query && (
                <button
                  type="button"
                  className="shop-search-clear"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </label>

            <div className="shop-refinements">
              <button
                type="button"
                className="shop-filter-chip"
                aria-pressed={vegOnly}
                onClick={() => setVegOnly((v) => !v)}
              >
                <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true">
                  <rect x="1.5" y="1.5" width="17" height="17" fill="#fff" stroke="#12803c" strokeWidth="2.4" />
                  <circle cx="10" cy="10" r="4.6" fill="#12803c" />
                </svg>
                <span>Veg labelled</span>
              </button>

              <label className="shop-sort">
                <span className="sr">Sort snacks</span>
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort snacks">
                  <option value="shelf">Shelf order</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                </select>
              </label>
            </div>
          </div>

          <div className="shop-status-row">
            <p className="shop-status-text" aria-live="polite">
              {filteredItems.length === 0 ? (
                'No snacks match that shelf filter.'
              ) : (
                <>
                  Showing <b>{filteredItems.length}</b> {filteredItems.length === 1 ? 'snack' : 'snacks'}
                  {query.trim() ? <> for “{query.trim()}”</> : null}
                  {!isFlatMode ? <> across {sections.length} {sections.length === 1 ? 'shelf' : 'shelves'}</> : null}
                </>
              )}
            </p>
            {hasActiveFilters && (
              <button type="button" className="shop-reset" onClick={resetFilters}>
                Reset filters
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Product Shelves */}
      <div className="shop-catalog" ref={catalogRef}>
        {filteredItems.length === 0 ? (
          <section className="shop-empty">
            <div className="shop-empty-card">
              <Mama small />
              <h2>Nothing on that shelf.</h2>
              <p>Try searching for wheat, ragi, oats, cashews or chocolate — or browse the whole pantry.</p>
              <button type="button" className="btn" onClick={resetFilters}>
                <span>Show all snacks</span>
                <Icon name="right" size={18} />
              </button>
            </div>
          </section>
        ) : isFlatMode ? (
          <section className="shop-shelf shop-shelf-results" aria-label="Filtered snacks">
            <div className="shop-shelf-inner">
              <header className="shop-shelf-head">
                <div className="shop-shelf-title">
                  <span className="shop-shelf-num">
                    {sortBy === 'price-asc' ? 'LOW → HIGH' : sortBy === 'price-desc' ? 'HIGH → LOW' : 'SEARCH'}
                  </span>
                  <h2>{query.trim() ? `Results for “${query.trim()}”` : category === 'all' ? 'All snacks' : categories.find((c) => c.id === category)?.label}</h2>
                </div>
                <span className="shop-shelf-count">
                  {filteredItems.length} {filteredItems.length === 1 ? 'snack' : 'snacks'}
                </span>
              </header>

              <div className="shop-grid">
                {filteredItems.map(({ product, variants }) => (
                  <ShopCard
                    key={product.id}
                    product={product}
                    variants={variants}
                    openSnack={openSnack}
                  />
                ))}
              </div>
            </div>
          </section>
        ) : (
          sections.map((section) => (
            <section
              className={`shop-shelf shop-shelf-${section.id}`}
              key={section.id}
              aria-labelledby={`shop-shelf-${section.id}`}
            >
              <div className="shop-shelf-inner">
                <header className="shop-shelf-head">
                  <div className="shop-shelf-title">
                    <span className="shop-shelf-num">Shelf {section.num}</span>
                    <h2 id={`shop-shelf-${section.id}`}>{section.label}</h2>
                    <p className="shop-shelf-blurb">{section.blurb}</p>
                  </div>
                  <div className="shop-shelf-aside">
                    <p className="shop-shelf-note hand" aria-hidden="true">{section.note}</p>
                    <span className="shop-shelf-count">
                      {section.items.length} {section.items.length === 1 ? 'snack' : 'snacks'}
                    </span>
                  </div>
                </header>

                <div className={`shop-grid ${section.items.length === 2 ? 'shop-grid-duo' : ''}`}>
                  {section.items.map(({ product, variants }) => (
                    <ShopCard
                      key={product.id}
                      product={product}
                      variants={variants}
                      openSnack={openSnack}
                    />
                  ))}
                </div>
              </div>
            </section>
          ))
        )}
      </div>

      {/* Gift Hamper & WhatsApp Callout */}
      <section className="shop-hamper-band" aria-labelledby="shop-hamper-heading">
        <div className="shop-hamper-inner">
          <div className="shop-hamper-copy">
            <p className="shop-hamper-kicker">Gifting from Chelamattom</p>
            <h2 id="shop-hamper-heading">Put together a Mama Coco hamper.</h2>
            <p>
              Let Mama pack a box by budget or hand-pick every jar yourself, complete with your handwritten note on the tag.
            </p>
            <div className="shop-hamper-actions">
              <button type="button" className="btn shop-btn-honey" onClick={() => goHomeSection('#hamper')}>
                <span>Build a gift hamper</span>
                <Icon name="right" size={18} />
              </button>
              <a
                className="btn line shop-btn-cream"
                href={whatsappUrl('Hello Mama Coco! I have a question about your snacks.')}
                target="_blank"
                rel="noreferrer"
              >
                <span>Ask on WhatsApp</span>
                <Icon name="out" size={16} />
              </a>
            </div>
          </div>

          <div className="shop-hamper-art" aria-hidden="true">
            <Bit img="rose" w={bitSize.rose[0]} h={bitSize.rose[1]} className="shop-hamper-bit shb1" />
            <Bit img="cashew-a" w={bitSize['cashew-a'][0]} h={bitSize['cashew-a'][1]} className="shop-hamper-bit shb2" />
            <Mama />
          </div>
        </div>
      </section>

      {/* Shop Footer */}
      <footer className="shop-footer">
        <div className="shop-footer-inner">
          <Link to="/" className="shop-foot-mark" aria-label="Mama Coco home" />
          <address>
            {site.address.map((line) => <span key={line}>{line}</span>)}
            <a href={`tel:+${site.whatsapp}`}>Call {site.phone}</a>
          </address>
          <ul className="shop-foot-links">
            <li><Link to="/">Story &amp; home</Link></li>
            <li><button type="button" onClick={() => goHomeSection('#hamper')}>Gift hamper</button></li>
            <li><Link to="/account">Your account</Link></li>
          </ul>
          <nav className="policy-links" aria-label="Help and policies">{policies.map((p) => <Link key={p.to} to={p.to}>{p.label}</Link>)}</nav>
          <p className="shop-foot-end">
            <span>© {new Date().getFullYear()} {site.address[0]}</span>
            <span lang="ml">സ്നേഹത്തോടെ, അമ്മ</span>
            <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: isCalm() ? 'auto' : 'smooth' })}>
              Back to top
            </button>
          </p>
          <Credit />
        </div>
      </footer>

      {/* Mobile Floating snackBox Dock when cart has items */}
      {count > 0 && (
        <div className="shop-mobile-dock">
          <button
            type="button"
            className="shop-dock-btn"
            onClick={() => setOpen(true)}
            aria-label={`Open your ${site.box}, ${count} ${count === 1 ? 'snack' : 'snacks'}, ${rupees(total)}`}
          >
            <span className="shop-dock-left">
              <b className="shop-dock-count">{landed}</b>
              <span>
                Open your {site.box}
                <small>{count} {count === 1 ? 'pack' : 'packs'} ready</small>
              </span>
            </span>
            <span className="shop-dock-right">
              <strong>{rupees(total)}</strong>
              <Icon name="right" size={18} />
            </span>
          </button>
        </div>
      )}
    </div>
  )
}
