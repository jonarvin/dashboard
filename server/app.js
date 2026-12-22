import { createServer } from 'node:http'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { addDays, dayOf, exerciseSeries, habitStats, isDate, isTime, mergeWorkouts, nextDue } from './logic.js'
import { authUrl, finishAuth, syncGoogle } from './google.js'
import { resolveNames, storeState, syncOpenGym } from './opengym.js'
import { sendAll, vapid } from './push.js'

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url))
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/chart.js': ['chart.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icon-180.png': ['icon-180.png', 'image/png'], '/icon-512.png': ['icon-512.png', 'image/png'],
  '/hanken-grotesk.woff2': ['fonts/hanken-grotesk.woff2', 'font/woff2'],
}
const REPEATS = ['', 'daily', 'weekdays', 'weekly', 'monthly']
const sha = s => createHash('sha256').update(s).digest()

class Bad extends Error { constructor(message, status = 400) { super(message); this.status = status } }
const text = (v, max, name) => {
  if (typeof v !== 'string' || !v.trim()) throw new Bad(`${name} saknas.`)
  return v.trim().slice(0, max)
}
const optional = (v, ok, name) => {
  if (v == null || v === '') return null
  if (!ok(v)) throw new Bad(`${name} är ogiltigt.`)
  return v
}

async function readJson(req, limit = 100_000) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    if ((size += c.length) > limit) throw new Bad('Filen är för stor.', 413)
    chunks.push(c)
  }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { throw new Bad('Innehållet är inte giltig JSON.') }
  if (!body || typeof body !== 'object') throw new Bad('Innehållet är inte giltig JSON.')
  return body
}

export function createApp({ db, password = '', publicUrl = 'http://localhost:3000', now = () => new Date() }) {
  const redirectUri = publicUrl + '/api/google/callback'
  const secure = publicUrl.startsWith('https:')
  const cookieName = secure ? '__Host-session' : 'session'
  const today = () => dayOf(now())
  const running = {}
  let failures = 0, blockedUntil = 0

  // Bara en synk per källa åt gången. Utfallet sparas så att det syns i gränssnittet.
  function sync(name) {
    const job = { google: syncGoogle, opengym: syncOpenGym }[name]
    return running[name] ??= job(db).then(
      () => db.setKv(`${name}_status`, { at: Date.now(), error: null }),
      e => { db.setKv(`${name}_status`, { at: Date.now(), error: e.message }) },
    ).finally(() => { delete running[name] })
  }
  const syncAll = () => Promise.all([db.kv('google_tokens') && sync('google'), db.kv('opengym') && sync('opengym')])

  function loggedIn(req) {
    if (!password) return true
    const token = (req.headers.cookie ?? '').split(/;\s*/).find(c => c.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
    return !!token && !!db.get('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?', sha(token).toString('hex'), Date.now())
  }

  function login(body, res) {
    if (Date.now() < blockedUntil) throw new Bad('För många försök. Vänta en minut.', 429)
    if (!timingSafeEqual(sha(String(body.password ?? '')), sha(password))) {
      if (++failures >= 5) { blockedUntil = Date.now() + 60e3; failures = 0 }
      throw new Bad('Fel lösenord.', 401)
    }
    failures = 0
    const token = randomBytes(32).toString('base64url'), days = 90
    db.run('DELETE FROM sessions WHERE expires < ?', Date.now())
    db.run('INSERT INTO sessions VALUES (?, ?)', sha(token).toString('hex'), Date.now() + days * 864e5)
    res.setHeader('set-cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${secure ? '; Secure' : ''}`)
    return { ok: true }
  }

  function state() {
    const t = today()
    const health = {}
    // openGym före google: en vägning där är inskriven för hand och får vinna
    for (const r of db.all("SELECT metric, date, value FROM health WHERE date >= ? ORDER BY date, source = 'opengym'", addDays(t, -89))) {
      (health[r.metric] ??= {})[r.date] = r.value
    }
    const rows = s => db.all('SELECT json FROM workouts WHERE source = ? ORDER BY date', s).map(r => ({ ...JSON.parse(r.json), source: s }))
    const gym = rows('opengym')
    const names = new Map(db.all('SELECT id, name FROM exercise_names').map(r => [r.id, r.name]))
    const nameOf = id => names.get(id) ?? `Övning ${id}`
    const workouts = mergeWorkouts(gym, rows('google')).filter(w => w.date >= addDays(t, -365))
      .map(({ entries, prs, ...w }) => ({ ...w, prs: prs.map(nameOf), entries: entries.map(e => ({ name: nameOf(e.id), sets: e.sets })) }))
    const habits = db.all('SELECT * FROM habits ORDER BY archived, id').map(({ reminded, ...h }) => {
      const logs = new Map(db.all('SELECT date, value FROM habit_logs WHERE habit_id = ?', h.id).map(r => [r.date, r.value]))
      return { ...h, ...habitStats(h, logs, t), logs: Object.fromEntries([...logs].filter(([d]) => d >= addDays(t, -120))) }
    })
    const client = db.kv('google_client'), og = db.kv('opengym')
    return {
      today: t, health, workouts, habits, exercises: exerciseSeries(gym, nameOf), weeklyGoal: db.kv('weekly_goal') ?? 3,
      tasks: db.all(`SELECT id, title, notes, due_date, due_time, repeat, done_at, parent_id FROM tasks
        WHERE done_at IS NULL OR done_at > ? ORDER BY done_at IS NOT NULL, due_date IS NULL, due_date, due_time IS NULL, due_time, id`, Date.now() - 7 * 864e5),
      google: { configured: !!client, clientId: client?.id ?? '', connected: !!db.kv('google_tokens'), redirectUri, ...db.kv('google_status') },
      opengym: { connected: !!og, url: og?.url ?? '', ...db.kv('opengym_status') },
      push: { key: vapid(db).publicKey }, hasLogin: !!password,
    }
  }

  const taskFields = b => {
    const due = optional(b.due_date, isDate, 'Datumet'), time = optional(b.due_time, isTime, 'Klockslaget')
    const repeat = b.repeat ?? ''
    if (!REPEATS.includes(repeat)) throw new Bad('Upprepningen är ogiltig.')
    // Klockslag eller upprepning utan datum betyder från och med i dag
    const date = due ?? (time || repeat ? today() : null)
    return [text(b.title, 300, 'Titeln'), String(b.notes ?? '').slice(0, 5000), date, time, repeat, date ? Number(date.slice(8)) : null]
  }
  const habitFields = b => {
    if (!['do', 'avoid'].includes(b.kind)) throw new Bad('Typen är ogiltig.')
    const target = Number(b.target ?? 1), perWeek = Number(b.per_week ?? 7)
    if (!(target > 0 && target < 1e6)) throw new Bad('Målet ska vara större än noll.')
    if (!Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) throw new Bad('Dagar per vecka ska vara 1 till 7.')
    const start = optional(b.start_date, isDate, 'Startdatumet') ?? today()
    if (start > today()) throw new Bad('Startdatumet kan inte ligga i framtiden.')
    return [text(b.name, 100, 'Namnet'), b.kind, target, String(b.unit ?? '').trim().slice(0, 20), perWeek, start, optional(b.remind_at, isTime, 'Klockslaget')]
  }
  const need = (table, id) => db.get(`SELECT * FROM ${table} WHERE id = ?`, id) ?? (() => { throw new Bad('Finns inte längre.', 404) })()

  function toggleTask(id, done) {
    const t = need('tasks', id)
    if (!!t.done_at === !!done) return
    if (done && t.repeat) {
      db.tx(() => {
        db.run(`INSERT INTO tasks (title, notes, due_date, due_time, done_at, created_at, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          t.title, t.notes, t.due_date, t.due_time, Date.now(), Date.now(), t.id)
        db.run('UPDATE tasks SET due_date = ? WHERE id = ?', nextDue(t.due_date, t.repeat, today(), t.anchor), t.id)
      })
    } else if (!done && t.parent_id) {
      // Ångra: ta bort den avklarade förekomsten och flytta tillbaka originalet
      db.tx(() => {
        db.run('UPDATE tasks SET due_date = min(due_date, ?) WHERE id = ?', t.due_date, t.parent_id)
        db.run('DELETE FROM tasks WHERE id = ?', id)
      })
    } else db.run('UPDATE tasks SET done_at = ? WHERE id = ?', done ? Date.now() : null, id)
  }

  const ok = { ok: true }
  const routes = {
    'GET /api/state': () => state(),
    'POST /api/tasks': b => { db.run('INSERT INTO tasks (title, notes, due_date, due_time, repeat, anchor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ...taskFields(b), Date.now()); return ok },
    'PUT /api/tasks/:id': (b, id) => { need('tasks', id); db.run('UPDATE tasks SET title = ?, notes = ?, due_date = ?, due_time = ?, repeat = ?, anchor = ? WHERE id = ?', ...taskFields(b), id); return ok },
    'DELETE /api/tasks/:id': (b, id) => { db.run('DELETE FROM tasks WHERE id = ?', id); return ok },
    'POST /api/tasks/:id/done': (b, id) => { toggleTask(id, b.done); return ok },
    'POST /api/habits': b => { db.run('INSERT INTO habits (name, kind, target, unit, per_week, start_date, remind_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ...habitFields(b)); return ok },
    'PUT /api/habits/:id': (b, id) => { need('habits', id); db.run('UPDATE habits SET name = ?, kind = ?, target = ?, unit = ?, per_week = ?, start_date = ?, remind_at = ? WHERE id = ?', ...habitFields(b), id); return ok },
    'POST /api/habits/:id/archive': (b, id) => { db.run('UPDATE habits SET archived = ? WHERE id = ?', b.archived ? 1 : 0, id); return ok },
    'DELETE /api/habits/:id': (b, id) => { db.run('DELETE FROM habits WHERE id = ?', id); return ok },
    'POST /api/habits/:id/log': (b, id) => {
      const h = need('habits', id), value = Number(b.value)
      if (!isDate(b.date) || b.date > today()) throw new Bad('Datumet är ogiltigt.')
      if (!(value >= 0 && value < 1e6)) throw new Bad('Värdet är ogiltigt.')
      if (value === 0) db.run('DELETE FROM habit_logs WHERE habit_id = ? AND date = ?', id, b.date)
      else db.run('INSERT INTO habit_logs VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', h.id, b.date, value)
      return ok
    },
    'PUT /api/settings': b => {
      const goal = Number(b.weeklyGoal)
      if (!Number.isInteger(goal) || goal < 1 || goal > 14) throw new Bad('Målet ska vara 1 till 14 pass.')
      db.setKv('weekly_goal', goal)
      return ok
    },
    'PUT /api/google/client': b => {
      db.setKv('google_client', { id: text(b.id, 300, 'Klient-id'), secret: text(b.secret, 300, 'Klienthemlighet') })
      return { url: authUrl(db, redirectUri) }
    },
    'POST /api/google/connect': () => {
      if (!db.kv('google_client')) throw new Bad('Fyll i klient-id och klienthemlighet först.')
      return { url: authUrl(db, redirectUri) }
    },
    'DELETE /api/google': async () => {
      const t = db.kv('google_tokens')
      await running.google
      for (const k of ['google_tokens', 'google_status', 'google_synced']) db.setKv(k, null)
      db.run("DELETE FROM health WHERE source = 'google'")
      db.run("DELETE FROM workouts WHERE source = 'google'")
      // Återkalla även hos Google. Misslyckas det är kopplingen ändå borta här.
      if (t) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: t.refresh }), signal: AbortSignal.timeout(8000) }).catch(() => {})
      return ok
    },
    'PUT /api/opengym': async b => {
      let url
      try { url = new URL(text(b.url, 500, 'Adressen')) } catch { throw new Bad('Skriv hela adressen, till exempel https://gym.example.com') }
      if (!['http:', 'https:'].includes(url.protocol)) throw new Bad('Adressen ska börja med http eller https.')
      const token = text(b.token, 500, 'Nyckeln')
      if (!/^ogt_[\w-]+$/.test(token)) throw new Bad('En API-nyckel från openGym börjar med ogt_.')
      await running.opengym
      const keys = ['opengym', 'opengym_rev', 'opengym_status'], before = keys.map(db.kv)
      db.setKv('opengym', { url: url.origin + url.pathname.replace(/\/+$/, ''), token })
      db.setKv('opengym_rev', null)
      await sync('opengym')
      const { error } = db.kv('opengym_status')
      if (error) {
        keys.forEach((k, i) => db.setKv(k, before[i]))
        throw new Bad(error)
      }
      return ok
    },
    'DELETE /api/opengym': async () => {
      await running.opengym
      for (const k of ['opengym', 'opengym_rev', 'opengym_status']) db.setKv(k, null)
      return ok
    },
    'POST /api/opengym/import': async b => {
      let count
      try { count = storeState(db, b) } catch (e) { throw new Bad(e.message) }
      await resolveNames(db)
      return { count }
    },
    'POST /api/sync': async () => { await syncAll(); return ok },
    'POST /api/push': b => {
      const s = b.subscription
      if (!/^https:\/\//.test(s?.endpoint ?? '') || !s.keys?.p256dh || !s.keys?.auth) throw new Bad('Prenumerationen är ogiltig.')
      db.run('INSERT OR REPLACE INTO push_subs VALUES (?, ?)', s.endpoint, JSON.stringify({ endpoint: s.endpoint, keys: s.keys }))
      return ok
    },
    'POST /api/push/off': b => { db.run('DELETE FROM push_subs WHERE endpoint = ?', String(b.endpoint)); return ok },
    'POST /api/push/test': async () => ({ sent: await sendAll(db, { title: 'Notiser fungerar', body: 'Så här ser en påminnelse ut.', tag: 'test' }, publicUrl) }),
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x')
    const json = (status, data) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)) }
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    // Utan lösenord svarar appen bara på localhost, även om en annan domän pekas om hit
    if (!password && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return json(403, { error: 'Sätt DASHBOARD_PASSWORD för att nå appen utifrån.' })

    if (!url.pathname.startsWith('/api/')) {
      const file = FILES[url.pathname]
      if (!file || req.method !== 'GET') return json(404, { error: 'Finns inte.' })
      const body = await readFile(PUBLIC + file[0])
      res.writeHead(200, { 'content-type': file[1], 'cache-control': 'no-cache' })
      return res.end(body)
    }
    if (url.pathname === '/api/healthz') return json(200, ok)
    // Egen header: går inte att skicka från en annan webbplats utan CORS, alltså CSRF-skydd
    if (req.method !== 'GET' && req.headers['x-dashboard'] !== '1') return json(403, { error: 'Otillåtet anrop.' })
    if (password && req.method === 'POST' && url.pathname === '/api/login') return json(200, login(await readJson(req), res))
    if (!loggedIn(req)) return json(401, { error: 'Logga in.' })
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      db.run('DELETE FROM sessions') // alla enheter
      return json(200, ok)
    }
    if (req.method === 'GET' && url.pathname === '/api/google/callback') {
      try {
        await finishAuth(db, Object.fromEntries(url.searchParams), redirectUri)
        db.setKv('google_status', null)
        sync('google')
      } catch (e) { db.setKv('google_status', { at: Date.now(), error: e.message }) }
      res.writeHead(302, { location: '/#installningar' })
      return res.end()
    }
    const id = url.pathname.match(/\/(\d+)(?=\/|$)/)?.[1]
    const route = routes[`${req.method} ${id ? url.pathname.replace(`/${id}`, '/:id') : url.pathname}`]
    if (!route) return json(404, { error: 'Finns inte.' })
    const body = req.method === 'GET' ? {} : await readJson(req, url.pathname === '/api/opengym/import' ? 50e6 : undefined)
    return json(200, await route(body, Number(id)))
  }

  const server = createServer((req, res) => handle(req, res).catch(e => {
    if (!(e instanceof Bad)) console.error(e)
    if (res.headersSent) return res.end()
    res.writeHead(e.status ?? 500, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: e instanceof Bad ? e.message : 'Något gick fel på servern.' }))
  }))
  return { server, syncAll }
}
