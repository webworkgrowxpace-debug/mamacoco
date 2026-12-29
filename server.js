// Starts the live site. Hostinger runs this file; on a PC use "npm run dev" instead.
import { createApp } from './server/live/app.js'
import { db } from './server/live/db.js'

const port = process.env.PORT || 3000
const server = createApp().listen(port, (err) => {
  if (err) throw err
  console.log(`Mama Coco is running on ${port}`)
  db().then(() => console.log('Mama Coco: database connected.'), (reason) => console.error('Mama Coco: database not connected.', reason.message))
})

process.on('unhandledRejection', (reason) => console.error('Mama Coco:', reason))
process.on('SIGTERM', () => {
  // Let running orders and messages finish before a new version takes over.
  server.close(() => setTimeout(() => process.exit(0), 5000))
  setTimeout(() => process.exit(0), 20_000).unref()
})
