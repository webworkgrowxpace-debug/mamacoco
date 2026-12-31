import { useEffect, useState } from 'react'
import { byId as staticById, sizesOf } from './data/products'
import { policies } from './data/site'
import { AuthProvider } from './lib/auth'
import { CatalogProvider } from './lib/catalogStore'
import { CartProvider } from './lib/cart'
import { useSnackRoute } from './lib/route'
import { Link, useRoute } from './lib/router'
import { Strip } from './ui/Strip'
import { CartDrawer } from './ui/CartDrawer'
import { Snack } from './ui/Snack'
import { Opening } from './chapters/Opening'
import { Ingredients } from './chapters/Ingredients'
import { Table } from './chapters/Table'
import { Day } from './chapters/Day'
import { Pantry } from './chapters/Pantry'
import { Seven } from './chapters/Seven'
import { Hamper } from './chapters/Hamper'
import { Finale } from './chapters/Finale'
import { AccountPage } from './pages/AccountPage'
import { AdminPage } from './pages/AdminPage'
import { OrderPage } from './pages/OrderPage'
import { PolicyPage } from './pages/PolicyPages'
import { ShopPage } from './pages/ShopPage'

const chapters = [Ingredients, Table, Day, Pantry, Seven, Hamper]
const ALL = chapters.length + 1

function useChapters() {
  const [shown, setShown] = useState(() => {
    const fresh = performance.getEntriesByType('navigation')[0]?.type === 'navigate'
    return fresh && !location.hash ? 0 : ALL
  })
  useEffect(() => {
    if (shown >= ALL) return
    let timer
    const next = () => { clearTimeout(timer); cancelAnimationFrame(raf); setShown(shown + 1) }
    const raf = requestAnimationFrame(() => { clearTimeout(timer); timer = setTimeout(next) })
    timer = setTimeout(next, 400)
    return () => { clearTimeout(timer); cancelAnimationFrame(raf) }
  }, [shown])
  return shown
}

function setMeta(selector, attr, value) {
  let el = document.head.querySelector(selector)
  if (!el) {
    el = document.createElement('meta')
    if (selector.includes('property=')) el.setAttribute('property', selector.match(/property="([^"]+)"/)[1])
    else if (selector.includes('name=')) el.setAttribute('name', selector.match(/name="([^"]+)"/)[1])
    document.head.appendChild(el)
  }
  el.setAttribute(attr, value)
}

function Storefront() {
  const { path, search } = useRoute()
  const snack = useSnackRoute()
  const shown = useChapters()

  const orderNumber = path.startsWith('/order/') ? decodeURIComponent(path.slice(7)) : undefined
  const isSnackPath = /^\/snack\/[\w-]+(?:\/reviews)?\/?$/.test(path)
  const backdropHome = isSnackPath && history.state?.snackFrom === '/'
  const policy = policies.find((p) => p.to === path)
  const isHome = path === '/' || path === '' || backdropHome

  useEffect(() => {
    if (snack.id && staticById[snack.id]) {
      const p = staticById[snack.id]
      const allSizes = sizesOf(p)
      const sizeStr = allSizes.map((s) => s.weight).join(' / ')
      const prices = allSizes.map((s) => s.price).filter((x) => x != null)
      const priceStr = prices.length ? `${prices.length > 1 ? 'from ' : ''}₹${Math.min(...prices)}` : ''
      const title = `${p.name}${priceStr ? ` — ${priceStr}` : ''} (${sizeStr}) · Mama Coco`
      const desc = [p.line, p.made ? `Made with: ${p.made}.` : '', p.veg ? '100% Vegetarian.' : p.egg ? 'Contains eggs.' : ''].filter(Boolean).join(' ')
      const imgUrl = `${window.location.origin}/img/share/${p.id}.jpg`
      const pageUrl = `${window.location.origin}/snack/${p.id}`
      document.title = title
      setMeta('meta[name="description"]', 'content', desc)
      setMeta('meta[property="og:title"]', 'content', title)
      setMeta('meta[property="og:description"]', 'content', desc)
      setMeta('meta[property="og:image"]', 'content', imgUrl)
      setMeta('meta[property="og:url"]', 'content', pageUrl)
      return
    }
    if (path === '/account') document.title = 'Your Account · Mama Coco'
    else if (path === '/admin') document.title = 'Admin · Mama Coco'
    else if (policy) document.title = `${policy.label} · Mama Coco`
    else if (path === '/shop') document.title = 'Shop · Mama Coco'
    else if (orderNumber) document.title = `Order #${orderNumber} · Mama Coco`
    else document.title = 'Mama Coco | Homemade cookies, bars and mixes from Kerala'
  }, [path, orderNumber, snack.id, policy])

  return (
    <>
      <Strip path={path} />
      {isHome ? (
        <>
          <main>
            <Opening />
            {chapters.slice(0, shown).map((Chapter, i) => <Chapter key={i} openSnack={snack.open} />)}
          </main>
          {shown >= ALL && <Finale />}
          <Snack {...snack} />
        </>
      ) : path === '/shop' || isSnackPath ? (
        <main id="main-content" className="mc-shell shop-shell">
          <ShopPage openSnack={snack.open} />
          <Snack {...snack} />
        </main>
      ) : path === '/account' ? (
        <main id="main-content" className="mc-shell"><AccountPage /></main>
      ) : path === '/admin' ? (
        <main id="main-content" className="mc-shell"><AdminPage /></main>
      ) : policy ? (
        <main id="main-content" className="mc-shell"><PolicyPage path={path} /></main>
      ) : orderNumber ? (
        <main id="main-content" className="mc-shell"><OrderPage key={orderNumber} orderNumber={orderNumber} search={search} /></main>
      ) : (
        <main id="main-content" className="mc-shell">
          <div className="mc-page mc-page-narrow">
            <div className="mc-card">
              <h1>Page not found</h1>
              <p className="fine">That shelf isn’t here — head back to the kitchen or browse all snacks.</p>
              <div className="mc-actions">
                <Link className="btn" to="/shop"><span>Shop all snacks</span></Link>
                <Link className="btn line" to="/"><span>Back to Mama Coco</span></Link>
              </div>
            </div>
          </div>
        </main>
      )}
      <CartDrawer />
    </>
  )
}

export function App() {
  return (
    <AuthProvider>
      <CatalogProvider>
        <CartProvider>
          <Storefront />
        </CartProvider>
      </CatalogProvider>
    </AuthProvider>
  )
}
