import { useCallback, useEffect, useState } from 'react'
import { byId } from '../data/products'

// Product pages live at #/snack/<id>, so they can be shared and the back button closes them.
const read = () => {
  const id = location.hash.match(/^#\/snack\/([\w-]+)$/)?.[1]
  return id && byId[id] ? (byId[id].of ?? id) : null
}

export function useSnackRoute() {
  const [id, setId] = useState(read)

  useEffect(() => {
    const on = () => setId(read())
    addEventListener('popstate', on)
    addEventListener('hashchange', on)
    return () => { removeEventListener('popstate', on); removeEventListener('hashchange', on) }
  }, [])

  const open = useCallback((next) => {
    const url = `#/snack/${next}`
    if (read()) history.replaceState(history.state, '', url)
    else history.pushState({ snack: true }, '', url)
    setId(next)
  }, [])

  const close = useCallback(() => {
    if (history.state?.snack) history.back()
    else history.replaceState(null, '', location.pathname + location.search)
    setId(null)
  }, [])

  return { id, open, close }
}
