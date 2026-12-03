# Mama Coco website

```
npm install
npm run dev      # work on it, http://localhost:5188
npm run build    # production files go to dist/
npm run preview  # look at the production build
npm run lint
```

## Where to change things

| What | File |
| --- | --- |
| Prices, weights, product names and lines | `src/data/products.js` |
| WhatsApp number and address | `src/data/site.js` |
| Words in the ingredients, calendar and day chapters | `src/data/story.js` |
| The WhatsApp order message | `src/lib/order.js` |
| Colours and fonts | top of `src/styles/base.css` |

A product with `price: null` shows "Ask the price" and opens WhatsApp. Put a number there and it
becomes a normal product everywhere: pantry, table, hamper, cart and search data.

## Colour themes (beta branch)

The "Colours" tab at the edge of the page switches themes. Each one also has a link, for example `/?theme=kasavu`:
`original`, `kasavu`, `vazhayila`, `chembarathi`, `kaayal`, `raathri`.

- Names and the picker swatches: `src/data/themes.js`
- The colours: `src/styles/themes.css`. A background and its text colour change together (`--sage` with `--on-sage`).
- Once one is chosen: copy its tokens into `:root` in `src/styles/base.css`, then remove `themes.css`, `themes.js`,
  `src/lib/theme.js`, `src/ui/ThemeTray.jsx` and the lines in `main.jsx` and `App.jsx` that use them.

## Before going live

- Set `og:image` in `index.html` to the full address, for example `https://your-domain/img/brand/share.jpg`.
- The site is static. Upload everything in `dist/` to any host.

## Images

- `assets/products`, `assets/brand`: the original photos and logos. The site does not load these.
- `public/img/packs`, `public/img/bits`: background-free cutouts made from those photos.
- `assets/cutouts-spare`: finished cutouts the site does not use yet.
