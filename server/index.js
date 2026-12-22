import { openDb } from './db.js'
import { createApp } from './app.js'
import { tick } from './push.js'

process.env.TZ ||= 'Europe/Stockholm'
const port = Number(process.env.PORT) || 3000
const password = process.env.DASHBOARD_PASSWORD || ''
const publicUrl = (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '')
const db = openDb(process.env.DATA_DIR || './data')
const { server, syncAll } = createApp({ db, password, publicUrl })

// Utan lösenord lyssnar appen bara på den egna datorn
server.listen(port, password ? '0.0.0.0' : '127.0.0.1', () =>
  console.log(`Dashboard: ${publicUrl}${password ? '' : ' (utan lösenord, bara på den här datorn)'}`))

let ticking = false
setInterval(async () => {
  if (ticking) return
  ticking = true
  try { await tick(db, publicUrl) } catch (e) { console.error(e) } finally { ticking = false }
}, 30_000)
syncAll()
setInterval(syncAll, 30 * 60_000)

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { db.close(); process.exit(0) })
