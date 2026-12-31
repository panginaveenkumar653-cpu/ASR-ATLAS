import { createApp } from './app.js'
import { openDb } from './db.js'

const port = Number(process.env.PORT || 4000)
const host = process.env.HOST || '127.0.0.1'
const db = openDb()

const server = createApp(db).listen(port, host, (error) => {
  if (error) {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : error)
    process.exit(1)
  }
  console.log(`ASR ATLAS API: http://${host}:${server.address().port}/api/v1`)
  if (!db.prepare('SELECT 1 FROM users').get()) console.log('No users yet. In another window, run: npm run add-user')
})
