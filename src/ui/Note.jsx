const arrows = {
  // Hand-drawn pen strokes. Each starts near the words and ends on the thing.
  swoop: 'M6 12c36 4 74 18 98 50M90 56l16 8 2-18',
  left: 'M112 10C82 10 44 20 12 58M10 38l0 22 22-4',
  up: 'M12 66C28 34 56 14 104 10M86 2l20 8-14 16',
}

/** A handwritten note, optionally with a pen arrow that draws itself. */
export function Note({ children, arrow, className = '' }) {
  return (
    <span className={`note ${className}`}>
      <span className="note-words">{children}</span>
      {arrow && (
        <svg className="note-arrow" viewBox="0 0 116 72" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path className="pen" pathLength="1" d={arrows[arrow]} />
        </svg>
      )}
    </span>
  )
}
