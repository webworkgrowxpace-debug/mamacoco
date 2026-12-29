import { useEffect } from 'react'

/** Accessible modal overlay sheet (uses z-index instead of top-layer showModal so Razorpay opens cleanly on top). */
export function Sheet({ open, onClose, className = '', label, children }) {
  useEffect(() => {
    if (!open) return undefined
    document.documentElement.classList.add('locked')
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      document.documentElement.classList.remove('locked')
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className={`sheet-backdrop sheet-backdrop-${className || 'default'}`}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`sheet ${className}`}
      >
        {children}
      </div>
    </div>
  )
}
