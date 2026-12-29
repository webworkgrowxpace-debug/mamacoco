let razorpayPromise = null

export function loadRazorpay() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser required'))
  if (window.Razorpay) return Promise.resolve(window.Razorpay)
  if (razorpayPromise) return razorpayPromise

  razorpayPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]')
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Razorpay), { once: true })
      existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay Checkout')), { once: true })
      return
    }
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.async = true
    script.onload = () => {
      if (window.Razorpay) resolve(window.Razorpay)
      else reject(new Error('Razorpay Checkout SDK unavailable'))
    }
    script.onerror = () => {
      razorpayPromise = null
      script.remove()
      reject(new Error('Could not load Razorpay Checkout. Check your internet connection.'))
    }
    document.head.appendChild(script)
  })

  return razorpayPromise
}
