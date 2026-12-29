const paths = {
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M19 5 5 19',
  right: 'M3 12h17M13 5l7 7-7 7',
  left: 'M21 12H4M11 5l-7 7 7 7',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  out: 'M7 17 18 6M9 6h9v9',
  share: 'M15 5l5 5-5 5M20 10H9a5 5 0 0 0-5 5v4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'M5 12.5 9.5 17 19 7.5',
}

export function Icon({ name, size = 20 }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

/** The green mark printed on the vegetarian packs. */
export function VegMark() {
  return (
    <span className="veg">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="1.5" width="17" height="17" fill="#fff" stroke="#12803c" strokeWidth="2.4" /><circle cx="10" cy="10" r="4.6" fill="#12803c" /></svg>
      Vegetarian
    </span>
  )
}

/** The brown mark printed on packs made with eggs. `short` fits beside a weight. */
export function EggMark({ short = false }) {
  return (
    <span className={short ? 'veg short' : 'veg'}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="1.5" width="17" height="17" fill="#fff" stroke="#8a2b12" strokeWidth="2.4" /><path d="M10 5l5 9.4H5z" fill="#8a2b12" /></svg>
      {short ? 'Has eggs' : 'Non-veg: contains eggs'}
    </span>
  )
}
