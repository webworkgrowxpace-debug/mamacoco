import { themes } from '../data/themes'

// Beta only. ?theme=<id> in the address wins, so one look can be shared as a link.
const KEY = 'mama-coco-theme'
const known = (id) => themes.some((t) => t.id === id)

export function currentTheme() {
  const asked = new URLSearchParams(location.search).get('theme')
  if (known(asked)) return asked
  try {
    const kept = localStorage.getItem(KEY)
    if (known(kept)) return kept
  } catch { /* private mode: just start from the original */ }
  return 'original'
}

export function applyTheme(id) {
  document.documentElement.dataset.theme = id
  const { dots } = themes.find((t) => t.id === id)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dots[0])
}

export function chooseTheme(id) {
  applyTheme(id)
  try { localStorage.setItem(KEY, id) } catch { /* nothing to keep it in */ }
  const url = new URL(location.href)
  url.searchParams.set('theme', id)
  history.replaceState(history.state, '', url)
}
