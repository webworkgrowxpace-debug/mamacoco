import { useEffect, useState } from 'react'

const current = () => ({ path: window.location.pathname, search: window.location.search })

export function navigate(to) {
  const url = new URL(to, window.location.origin)
  const target = url.pathname + url.search + url.hash
  if (target !== window.location.pathname + window.location.search + window.location.hash) {
    window.history.pushState(null, '', target)
    window.dispatchEvent(new PopStateEvent('popstate'))
    if (!url.hash) window.scrollTo(0, 0)
  }
}

export function useRoute() {
  const [route, setRoute] = useState(current)
  useEffect(() => {
    const sync = () => setRoute(current())
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])
  return route
}

export function Link({ to, onClick, children, ...props }) {
  const handle = (e) => {
    onClick?.(e)
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    navigate(to)
  }
  return <a href={to} onClick={handle} {...props}>{children}</a>
}
