import { mkdirSync, writeFileSync } from 'node:fs'
import { ALL_SKUS } from '../src/data/products.js'

const sqlStr = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`)
const sqlNum = (v) => (v === null || v === undefined ? 'NULL' : String(Number(v)))

const lines = [
  '-- ============================================================================',
  '-- Mama Coco Seed Data (auto-generated from src/data/products.js)',
  '-- Import database/schema.sql first, then import this file in phpMyAdmin.',
  '-- ============================================================================',
  '',
  'SET NAMES utf8mb4;',
  '',
]

ALL_SKUS.forEach((p, idx) => {
  const s = p.shipping || { weightGrams: 180, length: 14, breadth: 10, height: 6 }
  const imgUrl = p.pack?.file ? `/img/packs/${p.pack.file}.webp` : null
  lines.push(
    `INSERT INTO products (sku, parent_id, name, category, weight_label, price, made, line, note, veg, egg, weight_grams, length_cm, breadth_cm, height_cm, in_stock, is_active, image_url, sort_order) VALUES (${sqlStr(p.id)}, ${sqlStr(p.of || null)}, ${sqlStr(p.name)}, ${sqlStr(p.category)}, ${sqlStr(p.weight)}, ${sqlNum(p.price)}, ${sqlStr(p.made || null)}, ${sqlStr(p.line || '')}, ${sqlStr(p.note || '')}, ${p.veg ? 1 : 0}, ${p.egg ? 1 : 0}, ${sqlNum(s.weightGrams)}, ${sqlNum(s.length)}, ${sqlNum(s.breadth)}, ${sqlNum(s.height)}, ${p.inStock === false ? 0 : 1}, ${p.isActive === false ? 0 : 1}, ${sqlStr(imgUrl)}, ${idx + 1}) ON DUPLICATE KEY UPDATE name=VALUES(name), category=VALUES(category), weight_label=VALUES(weight_label), price=VALUES(price), weight_grams=VALUES(weight_grams), length_cm=VALUES(length_cm), breadth_cm=VALUES(breadth_cm), height_cm=VALUES(height_cm), image_url=VALUES(image_url), sort_order=VALUES(sort_order);`,
  )
})

mkdirSync('database', { recursive: true })
writeFileSync('database/seed.sql', lines.join('\n') + '\n', 'utf8')
console.log(`Generated database/seed.sql for ${ALL_SKUS.length} Mama Coco SKUs.`)
