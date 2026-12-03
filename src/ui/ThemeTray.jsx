import { useState } from 'react'
import { themes } from '../data/themes'
import { chooseTheme, currentTheme } from '../lib/theme'

/** Beta only: try each colour theme on the real page. Remove once one is chosen. */
export function ThemeTray() {
  const [open, setOpen] = useState(false)
  const [theme, setTheme] = useState(currentTheme)
  const pick = (id) => { setTheme(id); chooseTheme(id) }

  return (
    <aside className={`tray ${open ? 'open' : ''}`} aria-label="Colour themes">
      {open && (
        <fieldset className="tray-list">
          <legend>Colour theme</legend>
          {themes.map((t) => (
            <label key={t.id}>
              <input type="radio" name="theme" value={t.id} checked={t.id === theme} onChange={() => pick(t.id)} />
              <span className="dots" aria-hidden="true">{t.dots.map((c) => <b key={c} style={{ background: c }} />)}</span>
              <span>{t.name}<small>{t.words}</small></span>
            </label>
          ))}
        </fieldset>
      )}
      <button type="button" className="tray-tab" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close colours' : 'Colours'}</button>
    </aside>
  )
}
