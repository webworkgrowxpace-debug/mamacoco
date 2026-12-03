import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { products } from './src/data/products.js'
import { site } from './src/data/site.js'

// Structured data for search engines, written from the same catalogue the shop uses.
// Only confirmed prices become offers.
function structuredData() {
  const graph = [
    {
      '@type': 'Organization',
      name: 'Mama Coco',
      slogan: 'Homemade With Love',
      address: site.address.join(', '),
      contactPoint: { '@type': 'ContactPoint', contactType: 'sales', telephone: `+${site.whatsapp}` },
    },
    ...products.filter((p) => p.price).map((p) => ({
      '@type': 'Product',
      name: p.name,
      description: p.line,
      size: p.weight,
      brand: { '@type': 'Brand', name: 'Mama Coco' },
      offers: { '@type': 'Offer', price: p.price, priceCurrency: 'INR' },
    })),
  ]
  return {
    name: 'structured-data',
    transformIndexHtml: () => [{
      tag: 'script', attrs: { type: 'application/ld+json' }, injectTo: 'head',
      children: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }),
    }],
  }
}

export default defineConfig({
  plugins: [react(), structuredData()],
  server: { port: 5188, strictPort: true },
  build: { assetsInlineLimit: 2048 },
})
