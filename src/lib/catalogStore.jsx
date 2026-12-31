import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ALL_SKUS as STATIC_SKUS, byId as STATIC_BY_ID } from '../data/products'

const CatalogContext = createContext(null)

const DEFAULT_SETTINGS = {
  pickupPincode: '683550',
  packagingTareGrams: 60,
  freeShippingThreshold: 0,
  codEnabled: true,
}

export function CatalogProvider({ children }) {
  const [skus, setSkus] = useState(STATIC_SKUS)
  const [shippingSettings, setShippingSettings] = useState(DEFAULT_SETTINGS)
  const [isLive, setIsLive] = useState(false)
  const lastFetchRef = useRef(0)

  const refreshCatalog = useCallback(async () => {
    lastFetchRef.current = Date.now()
    try {
      const res = await fetch('/api/products', { credentials: 'same-origin', cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      if (Array.isArray(data.skus) && data.skus.length > 0) {
        // Merge live DB prices, weights, dimensions, stock over rich static visual metadata
        const merged = data.skus.map((live) => {
          const base = STATIC_BY_ID[live.id] || {}
          return {
            ...base,
            ...live,
            inStock: live.inStock !== false,
            isActive: live.isActive !== false,
            pack: base.pack || (live.imageUrl ? { file: live.id, url: live.imageUrl, w: 600, h: 720 } : undefined),
            ground: base.ground || '#fff3dd',
            ink: base.ink || '#2a120a',
            shipping: live.shipping || base.shipping,
          }
        })
        setSkus(merged)
        setIsLive(true)
      }
      if (data.shippingSettings) {
        setShippingSettings((prev) => ({ ...prev, ...data.shippingSettings }))
      }
    } catch {
      // Static fallback already loaded
    }
  }, [])

  useEffect(() => { refreshCatalog() }, [refreshCatalog])

  // Keep stock & prices fresh when switching back to this tab
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastFetchRef.current > 4000) refreshCatalog()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') onFocus()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refreshCatalog])

  const value = useMemo(() => {
    const skuMap = Object.fromEntries(skus.map((s) => [s.id, s]))
    return {
      skus,
      skuMap,
      // A snack the owner has hidden or deleted leaves the shop, but stays in an old snackBox as out of stock, so it can be removed there.
      byId: (id) => skuMap[id] || (isLive && STATIC_BY_ID[id] ? { ...STATIC_BY_ID[id], inStock: false, isActive: false } : STATIC_BY_ID[id]),
      shippingSettings,
      refreshCatalog,
    }
  }, [skus, isLive, shippingSettings, refreshCatalog])

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>
}

export const useCatalog = () => useContext(CatalogContext)
