import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { navigate } from '../lib/router'

function Stars({ value }) {
  const rounded = Math.round(Number(value) || 0)
  return (
    <span className="mc-stars" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= rounded ? 'is-filled' : ''} aria-hidden="true">★</span>
      ))}
    </span>
  )
}

export function ProductReviews({ product, onClose }) {
  const { user } = useAuth()
  const [reviews, setReviews] = useState([])
  const [summary, setSummary] = useState({ count: 0, average: 0 })
  const [eligibility, setEligibility] = useState({ loggedIn: false, canReview: false, hasReviewed: false, orderNumber: null, existingReview: null })
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [rating, setRating] = useState(5)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/reviews.php?product=${encodeURIComponent(product.id)}`, { credentials: 'same-origin' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not load reviews.')
      setReviews(data.reviews || [])
      setSummary(data.summary || { count: 0, average: 0 })
      const elig = data.eligibility || { loggedIn: false, canReview: false, hasReviewed: false, orderNumber: null, existingReview: null }
      setEligibility(elig)
      if (elig.existingReview) {
        setRating(elig.existingReview.rating)
        setTitle(elig.existingReview.title || '')
        setBody(elig.existingReview.body || '')
      } else {
        setRating(5)
        setTitle('')
        setBody('')
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [product.id])

  useEffect(() => { load() }, [load, user?.id])

  const submit = async (e) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (body.trim().length < 5) {
      setError('Write at least a short sentence about this snack.')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/reviews.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: product.id, rating, title: title.trim(), body: body.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save review.')
      setReviews(data.reviews || [])
      setSummary(data.summary || { count: 0, average: 0 })
      setEligibility(data.eligibility || eligibility)
      setEditing(false)
      setNotice(eligibility.hasReviewed ? 'Your verified review was updated!' : 'Thanks! Your verified review is now live.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const goSignIn = () => {
    onClose?.()
    navigate('/account')
  }

  const showForm = eligibility.canReview && (!eligibility.hasReviewed || editing)

  return (
    <section className="mc-reviews" id="reviews" aria-labelledby="mc-reviews-title">
      <div className="mc-reviews-head">
        <div>
          <h3 id="mc-reviews-title">Verified reviews</h3>
          {summary.count > 0 ? (
            <p className="mc-reviews-score">
              <Stars value={summary.average} />
              <strong>{summary.average.toFixed(1)}</strong>
              <span className="fine">({summary.count} verified {summary.count === 1 ? 'review' : 'reviews'})</span>
            </p>
          ) : (
            <p className="fine">No reviews yet · Verified buyers only</p>
          )}
        </div>
        <span className="mc-pill mc-pill-ok">✓ Ordered buyers only</span>
      </div>

      {!eligibility.loggedIn ? (
        <div className="mc-review-gate">
          <p className="fine">Only customers who have received <strong>{product.name}</strong> can leave a review. Sign in with the account you ordered from.</p>
          <button type="button" className="mc-mini mc-mini-dark" onClick={goSignIn}>Sign in to review</button>
        </div>
      ) : !eligibility.canReview ? (
        <div className="mc-review-gate">
          {eligibility.onTheWay
            ? <p className="fine">Your <strong>{product.name}</strong> is on its way. You can review it here once it is delivered.</p>
            : <p className="fine">Only customers who have received <strong>{product.name}</strong> can write a review. Ordered as a guest? Open your receipt link and tap “Save this order to my account”, or sign in with WhatsApp using the phone number on the order.</p>}
        </div>
      ) : showForm ? (
        <form className="mc-review-form" onSubmit={submit}>
          <div className="mc-card-head">
            <strong>{eligibility.hasReviewed ? 'Update your review' : 'Write your review'}</strong>
            {eligibility.orderNumber && <span className="mc-pill mc-pill-ok">✓ Order #{eligibility.orderNumber}</span>}
          </div>

          <div className="mc-star-picker" role="radiogroup" aria-label="Your rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`}
                className={n <= rating ? 'is-on' : ''}
                onClick={() => setRating(n)}
              >
                ★
              </button>
            ))}
            <span className="fine">{rating} / 5</span>
          </div>

          <label>
            Headline (optional)
            <input
              type="text"
              maxLength={140}
              placeholder="e.g. Super crunchy and just the right sweetness"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label>
            Your review
            <textarea
              rows={3}
              required
              minLength={5}
              maxLength={1000}
              placeholder={`How did you like ${product.name}?`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>

          {error && <p className="mc-err" role="alert">{error}</p>}
          {notice && <p className="mc-ok" role="status">{notice}</p>}

          <div className="mc-actions">
            <button type="submit" className="btn" disabled={busy}>
              <span>{busy ? 'Saving…' : eligibility.hasReviewed ? 'Save changes' : 'Post verified review'}</span>
            </button>
            {editing && (
              <button type="button" className="btn line" onClick={() => setEditing(false)}><span>Cancel</span></button>
            )}
          </div>
        </form>
      ) : (
        <div className="mc-review-gate">
          {notice && <p className="mc-ok" role="status">{notice}</p>}
          <p className="fine">You have already reviewed <strong>{product.name}</strong> as a verified buyer.</p>
          <button type="button" className="mc-mini" onClick={() => { setNotice(null); setEditing(true) }}>Edit your review</button>
        </div>
      )}

      {loading ? (
        <p className="fine">Loading reviews…</p>
      ) : reviews.length === 0 ? (
        <p className="fine mc-reviews-empty">No customer reviews yet. Every review shown here comes from a real Mama Coco order.</p>
      ) : (
        <ul className="mc-review-list">
          {reviews.map((rev) => (
            <li key={rev.id} className={`mc-review-card ${rev.isMine ? 'is-mine' : ''}`}>
              <div className="mc-card-head">
                <Stars value={rev.rating} />
                <span className="mc-pill mc-pill-ok">✓ Verified Buyer</span>
              </div>
              {rev.title && <strong>{rev.title}</strong>}
              <p className="mc-review-body">{rev.body}</p>
              <p className="fine">
                <b>{rev.authorName}</b> · {new Date(rev.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
