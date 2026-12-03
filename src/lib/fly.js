import { gsap, isCalm } from './motion'

const CROWD = 6 // quick tapping never fills the air with more packs than this
let air = 0

/**
 * A copy of the pack nearest to the pressed button leaps into the snackBox, then `land` runs.
 * Returns false when nothing flies (reduced motion, no pack in sight), so the caller can land at once.
 */
export function fly(id, from, land) {
  if (isCalm() || air >= CROWD) return false
  let pack
  for (let near = from; near && !pack; near = near.parentElement) pack = near.querySelector(`img[data-pack="${id}"]`)
  const a = pack?.getBoundingClientRect()
  if (!a?.width || a.bottom < 0 || a.top > innerHeight) return false

  // An open sheet sits above the whole page, so there the pack flies to the sheet's own button.
  const sheet = from.closest('dialog')
  const copy = new Image()
  copy.src = pack.currentSrc || pack.src
  copy.alt = ''
  copy.className = 'flyer'
  Object.assign(copy.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` })
  ;(sheet ?? document.body).append(copy)
  air++

  const done = () => { air--; copy.remove(); land() }
  // One frame later, because the sheet's button only exists once something is in the snackBox.
  requestAnimationFrame(() => {
    const b = (sheet ?? document).querySelector('[data-box]')?.getBoundingClientRect()
    if (!b) return done()
    const x = b.left + b.width / 2 - a.left - a.width / 2
    const y = gsap.utils.clamp(0, innerHeight, b.top + b.height / 2) - a.top - a.height / 2
    const small = Math.min(0.5, 34 / Math.max(a.width, a.height))
    const start = Math.min(1, 320 / Math.max(a.width, a.height))
    const lift = Math.min(90, a.height * 0.3)
    gsap.timeline({ onComplete: done })
      .fromTo(copy, { scale: 1 }, { scale: start, y: -lift, rotation: x > 0 ? -9 : 9, duration: 0.24, ease: 'power3.out' })
      .to(copy, { x, duration: 0.46, ease: 'power1.in' }, 0.16)
      .to(copy, { y, duration: 0.46, ease: 'power2.inOut' }, 0.16)
      .to(copy, { scale: small, rotation: x > 0 ? 30 : -30, duration: 0.46, ease: 'power2.in' }, 0.16)
      .to(copy, { opacity: 0, duration: 0.08 }, 0.56)
  })
  return true
}
