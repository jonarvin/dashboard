// Kör mot en lokal attrapp vars svar följer Googles publicerade discovery-schema (health v4).
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'

const seen = []
let failToken = null, failSteps = false
const interval = (s, e, day) => ({ startTime: s, endTime: e, startUtcOffset: '3600s', endUtcOffset: '3600s', ...(day ? { civilEndTime: { date: day } } : {}) })
const fake = createServer(async (req, res) => {
  let body = ''
  for await (const c of req) body += c
  const url = new URL(req.url, 'http://x')
  seen.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), body, auth: req.headers.authorization })
  const send = (o, status = 200) => { res.writeHead(status); res.end(JSON.stringify(o)) }
  if (url.pathname === '/token') return failToken ? send({ error: failToken }, 400) : send({ access_token: 'ny', refresh_token: 'r', expires_in: 3600 })
  const day = { year: 2026, month: 12, day: 21 }
  const type = url.pathname.split('/')[1]
  if (type === 'steps') {
    if (failSteps) return send({ error: { message: 'scope saknas' } }, 403)
    if (!JSON.parse(body).pageToken) return send({ rollupDataPoints: [{ civilStartTime: { date: day }, steps: { countSum: '8123' } }], nextPageToken: 'p2' })
    return send({ rollupDataPoints: [{ civilStartTime: { date: { ...day, day: 20 } }, steps: { countSum: '4000' } }] })
  }
  if (type === 'active-zone-minutes') return send({ rollupDataPoints: [{ civilStartTime: { date: day }, activeZoneMinutes: { sumInFatBurnHeartZone: '10', sumInCardioHeartZone: '12' } }] })
  if (type === 'weight') return send({ rollupDataPoints: [{ civilStartTime: { date: day }, weight: { weightGramsAvg: 80449 } }] })
  if (type === 'daily-resting-heart-rate') return send({ dataPoints: [{ dailyRestingHeartRate: { date: day, beatsPerMinute: '54' } }] })
  if (type === 'daily-heart-rate-variability') return send({})
  if (type === 'sleep') return send({ dataPoints: [
    { sleep: { interval: interval('2026-12-20T22:00:00Z', '2026-12-21T05:30:00Z', day), summary: { minutesAsleep: '420' } } },
    // tupplur utan civil tid: 23:30 UTC är 00:30 lokal tid nästa dag
    { sleep: { interval: interval('2026-12-20T22:45:00Z', '2026-12-20T23:30:00Z'), summary: { minutesAsleep: '20' } } }] })
  if (type === 'exercise') return send({ dataPoints: [{ dataPointName: 'x/1', exercise: { displayName: 'Löpning', interval: interval('2026-12-21T07:00:00Z', '2026-12-21T07:30:00Z'), metricsSummary: { distanceMillimeters: 5012000, averageHeartRateBeatsPerMinute: '151', caloriesKcal: 380.4 } } }] })
  send({}, 404)
})
fake.listen(0, '127.0.0.1')
await once(fake, 'listening')
const base = `http://127.0.0.1:${fake.address().port}`
process.env.GOOGLE_HEALTH_API = base + '/'
process.env.GOOGLE_TOKEN_URL = base + '/token'
const { authUrl, finishAuth, syncGoogle } = await import('../server/google.js')
const { openDb } = await import('../server/db.js')
test.after(() => { fake.closeAllConnections(); fake.close() })

const setup = () => { const db = openDb(':memory:'); db.setKv('google_client', { id: 'i', secret: 's' }); return db }
const now = new Date(2026, 11, 22, 12)

test('OAuth: state kontrolleras och används en gång', async () => {
  const db = setup()
  const url = new URL(authUrl(db, 'http://localhost:3000/api/google/callback'))
  assert.equal(url.searchParams.get('access_type'), 'offline')
  const state = url.searchParams.get('state')
  await assert.rejects(finishAuth(db, { code: 'c', state: 'fel' }, 'r'))
  await assert.rejects(finishAuth(db, { code: 'c', state }, 'r'))
  const again = new URL(authUrl(db, 'r')).searchParams.get('state')
  await finishAuth(db, { code: 'c', state: again }, 'r')
  assert.equal(db.kv('google_tokens').refresh, 'r')
})

test('synk: sidor, sömn per uppvakningsdag, pass och enheter', async () => {
  const db = setup()
  db.setKv('google_tokens', { access: 'gammal', refresh: 'r', expires: 0 })
  await syncGoogle(db, now)
  const get = (m, d = '2026-12-21') => db.get('SELECT value FROM health WHERE metric = ? AND date = ?', m, d)?.value
  assert.equal(get('steps'), 8123); assert.equal(get('steps', '2026-12-20'), 4000)
  assert.equal(get('azm'), 22); assert.equal(get('weight'), 80.4); assert.equal(get('rhr'), 54); assert.equal(get('sleep'), 440)
  const w = JSON.parse(db.get('SELECT json FROM workouts').json)
  assert.deepEqual([w.km, w.hr, w.kcal, w.date], [5.01, 151, 380, '2026-12-21'])
  assert.equal(seen.at(-1).auth, 'Bearer ny')
  assert.equal(seen.at(-1).query.filter, 'exercise.interval.civil_start_time >= "2026-09-24"')
  assert.deepEqual(JSON.parse(seen.find(s => s.path.startsWith('/steps')).body).range,
    { start: { date: { year: 2026, month: 9, day: 24 } }, end: { date: { year: 2026, month: 12, day: 23 } } })
})

test('ett fel på en datatyp stoppar inte resten', async () => {
  const db = setup()
  db.setKv('google_tokens', { access: 'a', refresh: 'r', expires: Date.now() + 1e6 })
  failSteps = true
  await assert.rejects(syncGoogle(db, now), /steps: scope saknas/)
  failSteps = false
  assert.equal(db.get("SELECT value FROM health WHERE metric = 'rhr'").value, 54)
})

test('återkallad åtkomst kopplar från med tydligt besked', async () => {
  const db = setup()
  db.setKv('google_tokens', { access: 'a', refresh: 'r', expires: 0 })
  failToken = 'invalid_grant'
  await assert.rejects(syncGoogle(db, now), /Anslut igen/)
  failToken = null
  assert.equal(db.kv('google_tokens'), null)
})
