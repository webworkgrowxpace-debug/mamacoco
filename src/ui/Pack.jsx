// Browsers keep pack photos for a week. Raise this when a photo changes under the same name (also in index.html).
const PHOTOS = 2

/** Product cutout with a small and a full-size source. `w` is the CSS width it shows at. */
export function Pack({ product, file, w, h, sizes = '40vw', eager = false, className = '', alt, style }) {
  const pack = product?.pack ?? { file, w, h }
  return (
    <img
      className={`pack ${className}`}
      data-pack={product?.id}
      src={`/img/packs/${pack.file}.webp?v=${PHOTOS}`}
      srcSet={`/img/packs/${pack.file}-sm.webp?v=${PHOTOS} ${Math.max(260, Math.floor(pack.w / 2))}w, /img/packs/${pack.file}.webp?v=${PHOTOS} ${pack.w}w`}
      sizes={sizes}
      width={pack.w}
      height={pack.h}
      alt={alt ?? (product ? `${product.name}, ${product.weight} pack` : '')}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable="false"
      style={style}
    />
  )
}

/** A loose ingredient or cookie. Decorative unless given alt text. */
export function Bit({ img, w, h, className = '', alt = '', style, eager = false }) {
  return (
    <img
      className={`bit ${className}`}
      src={`/img/bits/${img}.webp`}
      width={w}
      height={h}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable="false"
      style={style}
    />
  )
}

/** Mama, as drawn in the logo. */
export function Mama({ className = '', small = false, alt = '', eager = false }) {
  return (
    <img
      className={`mama ${className}`}
      src={small ? '/img/brand/mama-sm.webp' : '/img/brand/mama.webp'}
      width={small ? 280 : 536}
      height={small ? 379 : 725}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable="false"
    />
  )
}
