import { useLayoutEffect, useRef } from 'react'
import { settle } from '../lib/motion'

const MIN = 50
const MID = 100
const MAX = 150
const FACE = '900 40px Anybody'

const mounted = new Set()
const queue = new Set()
let ready = false
let asked = false

/**
 * Measures every waiting line together. Writes and reads are never interleaved, so a page
 * full of headlines costs a handful of layouts instead of a few hundred.
 */
function flush() {
  asked = false
  const items = []
  for (const it of queue) {
    const { el } = it
    const box = el.parentElement
    if (!box) continue
    const st = getComputedStyle(box)
    const room = box.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)
    if (room > 0) items.push({ it, el, room, k: box.getBoundingClientRect().width / box.offsetWidth || 1, last: box.clientWidth })
  }
  queue.clear()
  if (!items.length) return

  const measure = (pick) => {
    items.forEach((i) => i.el.style.setProperty('--w', pick(i)))
    return items.map((i) => i.el.getBoundingClientRect().width / i.k)
  }
  items.forEach((i) => { i.el.style.fontSize = ''; i.el.classList.add('sizing') })
  const a = measure(() => MIN)
  const b = measure(() => MID)
  const c = measure(() => MAX)
  // Width is close to linear between the font's masters: interpolate, then correct twice.
  items.forEach((i, n) => {
    i.slope = i.room < b[n] ? (b[n] - a[n]) / (MID - MIN) : (c[n] - b[n]) / (MAX - MID)
    i.w = i.room <= a[n] ? MIN : i.room >= c[n] ? MAX : i.room < b[n] ? MIN + (i.room - a[n]) / i.slope : MID + (i.room - b[n]) / i.slope
    i.held = i.w === MIN || i.w === MAX
    if (i.room < a[n]) i.size = `${(parseFloat(getComputedStyle(i.el).fontSize) * i.room) / a[n] - 0.2}px`
  })
  for (let pass = 0; pass < 2; pass++) {
    const now = measure((i) => i.w)
    items.forEach((i, n) => { if (!i.held) i.w = Math.min(MAX, Math.max(MIN, i.w + (i.room - 0.6 - now[n]) / i.slope)) })
  }
  items.forEach((i) => {
    i.el.style.setProperty('--w', i.w.toFixed(2))
    if (i.size) i.el.style.fontSize = i.size
    i.it.last = i.last
  })
  // Land on the new width before transitions come back, or the letters would animate to it.
  items[0].el.getBoundingClientRect()
  items.forEach((i) => { i.el.classList.remove('sizing'); i.el.classList.add('set') })
  settle()
}

function ask(it) {
  queue.add(it)
  if (!ready || asked) return
  asked = true
  queueMicrotask(flush)
}

// Fitting the fallback face would be wasted work and a visible jump, so wait for Anybody.
// If it never comes, fit whatever there is.
const start = () => { ready = true; mounted.forEach(ask) }
document.fonts.load(FACE).then(start, start)
setTimeout(() => { if (!ready) start() }, 2500)

/**
 * One line of display type that stretches its own width axis (Anybody, 50 to 150)
 * until it exactly fills the parent. If even the narrowest cut is too wide, the size drops.
 */
export function Fit({ children }) {
  const ref = useRef(null)

  useLayoutEffect(() => {
    const it = { el: ref.current, last: 0 }
    const box = it.el.parentElement
    mounted.add(it)
    ask(it)
    const ro = new ResizeObserver(() => { if (Math.abs(box.clientWidth - it.last) > 1) ask(it) })
    ro.observe(box)
    return () => { mounted.delete(it); queue.delete(it); ro.disconnect() }
  }, [children])

  return <span ref={ref} className="fit">{children}</span>
}
