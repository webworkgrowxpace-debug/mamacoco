# Mama Coco website

```
npm install
npm run dev      # work on it, http://localhost:5188
npm run build    # production files go to dist/
npm run preview  # look at the production build
npm run lint
```

## Setup on a new Windows laptop

1. Right-click the ZIP, choose **Extract All**, and open the new folder.
2. Double-click `setup.bat`. If a blue "Windows protected your PC" box opens, choose **More info**, then **Run anyway**.
3. It checks Node.js, installs a copy for this project if it is missing or too old, installs the packages, and opens the project. The first time needs internet.
4. Later, double-click `start.bat`.

## Where to change things

| What | File |
| --- | --- |
| Prices, weights, product names and lines | `src/data/products.js` |
| WhatsApp number and address | `src/data/site.js` |
| Words in the ingredients and day chapters | `src/data/story.js` |
| The WhatsApp order message | `src/lib/order.js` |
| Colours and fonts | top of `src/styles/base.css` |

A product with `price: null` shows "Ask the price" and opens WhatsApp. Put a number there and it
becomes a normal product everywhere: pantry, table, hamper, cart and search data.

## Before going live

- Set `og:image` in `index.html` to the full address, for example `https://your-domain/img/brand/share.jpg`.
- The site is static. Upload everything in `dist/` to any host.

## Images

- `assets/photos-2026-12-08`: Mama Coco's own phone photos. The pack cutouts are made from these
  (Homestyle Wheat Cookies has none yet and still uses its older picture).
  The hero is the exception: it keeps the earlier studio cutouts (`nutella-hand`, `hero-oats`, `hero-granola`).
- `assets/products`, `assets/brand`: the earlier pictures and logos. The site does not load these.
- `public/img/packs`, `public/img/bits`: background-free cutouts made from those photos.
- `assets/cutouts-spare`: finished cutouts the site does not use yet.
