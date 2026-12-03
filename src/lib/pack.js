/**
 * Fill a hamper up to a budget, never past it. Tries many random mixes and keeps the one that is
 * the most varied and leaves the least change, so pressing again gives a different good answer.
 * `kept` are ids already chosen by hand: they count towards the budget and stay.
 * `last` is the previous answer, skipped whenever another one fits.
 */
export function packFor(budget, shelf, kept = [], last = []) {
  const price = Object.fromEntries(shelf.map((p) => [p.id, p.price]))
  const spent = kept.reduce((n, id) => n + price[id], 0)
  const name = (ids) => [...ids].sort().join()
  let best = []
  let top = -Infinity
  for (let t = 0; t < 80; t++) {
    // One jar that eats most of the budget is not a hamper.
    const pool = shelf.filter((p) => p.price <= budget * 0.6).sort(() => Math.random() - 0.5)
    const mix = []
    let sum = spent
    // One of each first, then second helpings.
    for (const most of [1, 2, 3]) {
      for (const p of pool) {
        const have = kept.filter((id) => id === p.id).length + mix.filter((id) => id === p.id).length
        if (have < most && sum + p.price <= budget) { mix.push(p.id); sum += p.price }
      }
    }
    const kinds = new Set([...kept, ...mix]).size
    const score = (sum / budget) * 2 + (kinds / (kept.length + mix.length || 1)) + Math.min(kinds, 8) * 0.08 + Math.random() * 0.45 - (name(mix) === name(last) ? 2 : 0)
    if (mix.length && score > top) { top = score; best = mix }
  }
  return best
}
