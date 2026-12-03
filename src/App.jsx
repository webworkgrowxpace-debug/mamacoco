import { useEffect, useState } from 'react'
import { CartProvider } from './lib/cart'
import { useSnackRoute } from './lib/route'
import { Strip } from './ui/Strip'
import { CartDrawer } from './ui/CartDrawer'
import { ThemeTray } from './ui/ThemeTray'
import { Snack } from './ui/Snack'
import { Opening } from './chapters/Opening'
import { Ingredients } from './chapters/Ingredients'
import { Making } from './chapters/Making'
import { Table } from './chapters/Table'
import { Day } from './chapters/Day'
import { Pantry } from './chapters/Pantry'
import { Seven } from './chapters/Seven'
import { Hamper } from './chapters/Hamper'
import { Finale } from './chapters/Finale'

const chapters = [Ingredients, Making, Table, Day, Pantry, Seven, Hamper]
const ALL = chapters.length + 1 // and the finale

/**
 * The opening paints first, then one chapter per frame joins below the fold, so a slow phone
 * never lays out the whole page in one go. A reload or a deep link needs the full height at
 * once for the scroll position, so those mount everything together.
 */
function useChapters() {
  const [shown, setShown] = useState(() => {
    const fresh = performance.getEntriesByType('navigation')[0]?.type === 'navigate'
    return fresh && !location.hash ? 0 : ALL
  })
  useEffect(() => {
    if (shown >= ALL) return
    let timer
    // A hidden tab gets no frames, so the timer alone must be enough to carry on.
    const next = () => { clearTimeout(timer); cancelAnimationFrame(raf); setShown(shown + 1) }
    const raf = requestAnimationFrame(() => { clearTimeout(timer); timer = setTimeout(next) })
    timer = setTimeout(next, 400)
    return () => { clearTimeout(timer); cancelAnimationFrame(raf) }
  }, [shown])
  return shown
}

export function App() {
  const snack = useSnackRoute()
  const shown = useChapters()
  return (
    <CartProvider>
      <Strip />
      <main>
        <Opening />
        {chapters.slice(0, shown).map((Chapter, i) => <Chapter key={i} openSnack={snack.open} />)}
      </main>
      {shown >= ALL && <Finale />}
      <Snack {...snack} />
      <CartDrawer />
      <ThemeTray />
    </CartProvider>
  )
}
