import { useCallback, useEffect, useState } from 'react'
import { byId } from '../data/products'

// Product pages live at clean /snack/<id> URLs (with legacy #/snack/<id> still supported)
// so copying the address bar OR clicking Share always gives a WhatsApp-previewable URL.
const read = () => {
  const pathMatch = location.pathname.match(/^\/snack\/([\w-]+)(?:\/(reviews))?\/?$/)
  if (pathMatch) {
    const id = pathMatch[1]
    if (byId[id]) return { id: byId[id].of ?? id, focusReviews: pathMatch[2] === 'reviews' }
  }
  const m = location.hash.match(/^#\/snack\/([\w-]+)(?:\/(reviews))?/)
  const id = m?.[1]
  if (!id || !byId[id]) return { id: null, focusReviews: false }
  return { id: byId[id].of ?? id, focusReviews: m?.[2] === 'reviews' || location.hash.includes('review=1') }
}

export function useSnackRoute() {
  const [state, setState] = useState(read)

  useEffect(() => {
    const on = () => setState(read())
    addEventListener('popstate', on)
    addEventListener('hashchange', on)
    return () => { removeEventListener('popstate', on); removeEventListener('hashchange', on) }
  }, [])

  const open = useCallback((next, { reviews = false } = {}) => {
    const targetPath = reviews ? `/snack/${next}/reviews` : `/snack/${next}`
    const curr = read()
    const fromPath = curr.id
      ? (history.state?.snackFrom || '/shop')
      : (location.pathname === '/' || location.pathname === '/shop' ? location.pathname : '/shop')
    if (curr.id) {
      history.replaceState({ ...history.state, snack: true, snackFrom: fromPath }, '', targetPath)
    } else {
      history.pushState({ snack: true, snackFrom: fromPath }, '', targetPath)
    }
    window.dispatchEvent(new PopStateEvent('popstate'))
    setState({ id: next, focusReviews: reviews })
  }, [])

  const close = useCallback(() => {
    if (history.state?.snack) {
      history.back()
      return
    }
    const fallback = history.state?.snackFrom || '/shop'
    history.pushState({}, '', fallback)
    window.dispatchEvent(new PopStateEvent('popstate'))
    setState({ id: null, focusReviews: false })
  }, [])

  return { id: state.id, focusReviews: state.focusReviews, open, close }
}
