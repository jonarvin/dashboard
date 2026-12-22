import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { openDb } from '../server/db.js'
import { createApp } from '../server/app.js'
import { dueReminders, tick } from '../server/push.js'
import { storeState } from '../server/opengym.js'

const listen = async s => { s.listen(0, '127.0.0.1'); await once(s, 'listening'); return `http://127.0.0.1:${s.address().port}` }

async function start(t, opts = {}) {
  const db = openDb(':memory:')
  const { server } = createApp({ db, now: () => new Date(2026, 11, 22, 12), ...opts })
  const base = await listen(server)
  t.after(() => { server.closeAllConnections(); server.close() })
  const call = async (method, path, body, headers = { 'x-dashboard': '1' }) => {
    const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body), redirect: 'manual' })
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) }
  }
  return { db, call, base }
}

test('uppgifter: skapa, bocka av återkommande och ångra', async t => {
  const { call } = await start(t)
  assert.equal((await call('POST', '/api/tasks', { title: 'Vattna', due_date: '2026-12-22', repeat: 'daily' })).status, 200)
  const id = (await call('GET', '/api/state')).body.tasks[0].id
  await call('POST', `/api/tasks/${id}/done`, { done: true })
  let { tasks } = (await call('GET', '/api/state')).body
  assert.deepEqual(tasks.map(x => [x.due_date, !!x.done_at]), [['2026-12-23', false], ['2026-12-22', true]])
  await call('POST', `/api/tasks/${tasks[1].id}/done`, { done: false })
  ;({ tasks } = (await call('GET', '/api/state')).body)
  assert.deepEqual(tasks.map(x => [x.due_date, !!x.done_at]), [['2026-12-22', false]])
  assert.equal((await call('POST', '/api/tasks', { title: ' ' })).status, 400)
  assert.equal((await call('POST', '/api/tasks', { title: 'x', due_date: '2026-02-30' })).status, 400)
})

test('vanor: logga, nollställ, avvisa framtida datum', async t => {
  const { call } = await start(t)
  await call('POST', '/api/habits', { name: 'Läsa', kind: 'do', target: 20, unit: 'min' })
  await call('POST', '/api/habits/1/log', { date: '2026-12-22', value: 25 })
  let h = (await call('GET', '/api/state')).body.habits[0]
  assert.equal(h.streak, 1); assert.equal(h.unit, 'min'); assert.equal(h.logs['2026-12-22'], 25)
  await call('POST', '/api/habits/1/log', { date: '2026-12-22', value: 0 })
  h = (await call('GET', '/api/state')).body.habits[0]
  assert.equal(h.streak, 0)
  assert.equal((await call('POST', '/api/habits/1/log', { date: '2026-12-23', value: 1 })).status, 400)
})

test('inloggning, CSRF-header och spärr', async t => {
  const { call } = await start(t, { password: 'hemligt' })
  assert.equal((await call('GET', '/api/state')).status, 401)
  assert.equal((await call('POST', '/api/login', { password: 'hemligt' }, {})).status, 403)
  const ok = await call('POST', '/api/login', { password: 'hemligt' })
  const cookie = ok.headers.get('set-cookie').split(';')[0]
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/)
  assert.equal((await call('GET', '/api/state', null, { cookie })).status, 200)
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/login', { password: 'fel' })).status, 401)
  assert.equal((await call('POST', '/api/login', { password: 'hemligt' })).status, 429)
})

test('hemligheter lämnar aldrig servern', async t => {
  const { db, call } = await start(t)
  await call('PUT', '/api/google/client', { id: 'klient', secret: 'SUPERHEMLIG' })
  db.setKv('google_tokens', { access: 'AAA', refresh: 'RRR', expires: 0 })
  db.setKv('opengym', { url: 'https://gym.example', token: 'ogt_TOKEN' })
  const s = JSON.stringify((await call('GET', '/api/state')).body)
  for (const secret of ['SUPERHEMLIG', 'AAA', 'RRR', 'ogt_TOKEN', db.kv('vapid').privateKey]) assert.ok(!s.includes(secret))
})

test('påminnelser skickas en gång, och igen först när de nått fram', async t => {
  const { db, call } = await start(t)
  await call('POST', '/api/tasks', { title: 'Ring', due_date: '2026-12-22', due_time: '11:30' })
  await call('POST', '/api/tasks', { title: 'Senare', due_date: '2026-12-22', due_time: '18:00' })
  await call('POST', '/api/tasks', { title: 'Gammal', due_date: '2026-12-20', due_time: '08:00' })
  await call('POST', '/api/habits', { name: 'Läsa', kind: 'do', remind_at: '10:00' })
  const now = new Date(2026, 11, 22, 12)
  assert.deepEqual(dueReminders(db, now).map(r => r.payload.title), ['Ring', 'Läsa'])
  await tick(db, '', now, async () => 0)
  assert.equal(dueReminders(db, now).length, 2)
  await tick(db, '', now, async () => 1)
  assert.equal(dueReminders(db, now).length, 0)
})

test('openGym: hämtar med nyckel, läser bara om när något ändrats', async t => {
  const hits = []
  const gym = createServer((req, res) => {
    hits.push(req.url)
    if (req.headers.authorization !== 'Bearer ogt_abc') return res.writeHead(401).end('{}')
    res.end(JSON.stringify(req.url.endsWith('/rev') ? { rev: 4 } : { rev: 4, state: {
      unit: 'kg', bodyweight: [{ d: '2026-12-20', w: 80.4 }], customEx: [{ id: 'c1', n: 'Egen press' }],
      workouts: [{ id: 'w1', d: '2026-12-20', name: 'Push', entries: [{ id: 'c1', sets: [{ w: 60, r: 5, done: true }] }] }] } }))
  })
  const url = await listen(gym)
  t.after(() => { gym.closeAllConnections(); gym.close() })
  const { call } = await start(t)
  assert.match((await call('PUT', '/api/opengym', { url, token: 'ogt_fel' })).body.error, /godkänner inte/)
  assert.equal((await call('GET', '/api/state')).body.opengym.connected, false)
  assert.equal((await call('PUT', '/api/opengym', { url: url + '/', token: 'ogt_abc' })).status, 200)
  // Ett misslyckat byte får inte förstöra en fungerande koppling
  await call('PUT', '/api/opengym', { url, token: 'ogt_fel' })
  assert.deepEqual([(await call('GET', '/api/state')).body.opengym].map(o => [o.connected, o.error]), [[true, null]])
  await call('POST', '/api/sync')
  assert.equal(hits.filter(u => u === '/api/token/data').length, 1)
  const s = (await call('GET', '/api/state')).body
  assert.equal(s.health.weight['2026-12-20'], 80.4)
  assert.deepEqual(s.exercises[0], { id: 'c1', name: 'Egen press', metric: '1rm', sessions: 1, points: [{ date: '2026-12-20', value: 70 }] })
})

test('fel fil vid import rör inte befintlig data', async t => {
  const { db, call } = await start(t)
  storeState(db, { workouts: [{ id: 'w1', d: '2026-12-20', entries: [] }] })
  assert.equal((await call('POST', '/api/opengym/import', { foo: 1 })).status, 400)
  assert.equal((await call('GET', '/api/state')).body.workouts.length, 1)
})
