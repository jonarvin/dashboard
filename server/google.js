import { createHash, randomBytes } from 'node:crypto'
import { addDays, dayOf } from './logic.js'

const API = process.env.GOOGLE_HEALTH_API || 'https://health.googleapis.com/v4/users/me/dataTypes/'
const TOKEN = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token'
const SCOPES = ['activity_and_fitness', 'sleep', 'health_metrics_and_measurements']
  .map(s => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`)

export function authUrl(db, redirectUri) {
  const state = randomBytes(24).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  db.setKv('google_oauth', { state, verifier, at: Date.now() })
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: db.kv('google_client').id, redirect_uri: redirectUri, response_type: 'code',
    scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })
}

async function tokenRequest(db, params) {
  const { id, secret } = db.kv('google_client')
  const res = await fetch(TOKEN, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }),
    signal: AbortSignal.timeout(20_000),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(`Google nekade inloggningen (${body.error || res.status}).`), { code: body.error })
  return body
}

export async function finishAuth(db, { code, state }, redirectUri) {
  const pending = db.kv('google_oauth')
  db.setKv('google_oauth', null)
  if (!code || !pending || state !== pending.state || Date.now() - pending.at > 15 * 60e3) {
    throw new Error('Inloggningen avbröts eller tog för lång tid. Försök igen.')
  }
  const t = await tokenRequest(db, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: pending.verifier })
  if (!t.refresh_token) throw new Error('Google skickade ingen långlivad nyckel. Försök igen.')
  db.setKv('google_tokens', { access: t.access_token, refresh: t.refresh_token, expires: Date.now() + t.expires_in * 1000 })
  db.setKv('google_synced', null)
}

async function accessToken(db) {
  const t = db.kv('google_tokens')
  if (t.expires > Date.now() + 60e3) return t.access
  try {
    const n = await tokenRequest(db, { grant_type: 'refresh_token', refresh_token: t.refresh })
    db.setKv('google_tokens', { access: n.access_token, refresh: n.refresh_token ?? t.refresh, expires: Date.now() + n.expires_in * 1000 })
    return n.access_token
  } catch (e) {
    if (e.code !== 'invalid_grant') throw e
    db.setKv('google_tokens', null)
    throw new Error('Google-kopplingen har gått ut. Anslut igen. Händer det varje vecka står appen kvar i testläge hos Google, se README.')
  }
}

async function call(db, path, { query, body } = {}) {
  const res = await fetch(API + path + (query ? '?' + new URLSearchParams(query) : ''), {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${await accessToken(db)}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error?.message?.slice(0, 200) || `Google svarade ${res.status}`)
  return data
}

async function pages(field, fetchPage) {
  const out = []
  let token
  for (let i = 0; i < 100; i++) {
    const page = await fetchPage(token)
    out.push(...(page[field] ?? []))
    if (!(token = page.nextPageToken)) return out
  }
  throw new Error('Orimligt många sidor från Google')
}

const civil = s => { const [year, month, day] = s.split('-').map(Number); return { date: { year, month, day } } }
const iso = d => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
const int = v => Number(v) || 0

const rollup = (db, type, from, to) => pages('rollupDataPoints', pageToken => call(db, `${type}/dataPoints:dailyRollUp`, {
  body: { range: { start: civil(from), end: civil(to) }, windowSizeDays: 1, ...(pageToken ? { pageToken } : {}) },
}))
const list = (db, type, filter, extra = '') => pages('dataPoints', pageToken => call(db, `${type}/dataPoints${extra}`, {
  query: { filter, ...(pageToken ? { pageToken } : {}) },
}))

// Varje källa ger rader [metric, datum, värde]
const METRICS = [
  { names: ['steps'], load: async (db, a, b) => (await rollup(db, 'steps', a, b))
    .filter(p => p.steps).map(p => ['steps', iso(p.civilStartTime.date), int(p.steps.countSum)]) },
  { names: ['azm'], load: async (db, a, b) => (await rollup(db, 'active-zone-minutes', a, b))
    .filter(p => p.activeZoneMinutes).map(p => ['azm', iso(p.civilStartTime.date),
      int(p.activeZoneMinutes.sumInFatBurnHeartZone) + int(p.activeZoneMinutes.sumInCardioHeartZone) + int(p.activeZoneMinutes.sumInPeakHeartZone)]) },
  { names: ['weight'], load: async (db, a, b) => (await rollup(db, 'weight', a, b))
    .filter(p => p.weight?.weightGramsAvg).map(p => ['weight', iso(p.civilStartTime.date), Math.round(p.weight.weightGramsAvg / 100) / 10]) },
  { names: ['rhr'], load: async (db, a) => (await list(db, 'daily-resting-heart-rate', `daily_resting_heart_rate.date >= "${a}"`))
    .filter(p => p.dailyRestingHeartRate).map(p => ['rhr', iso(p.dailyRestingHeartRate.date), int(p.dailyRestingHeartRate.beatsPerMinute)]) },
  { names: ['hrv'], load: async (db, a) => (await list(db, 'daily-heart-rate-variability', `daily_heart_rate_variability.date >= "${a}"`))
    .filter(p => p.dailyHeartRateVariability?.averageHeartRateVariabilityMilliseconds)
    .map(p => ['hrv', iso(p.dailyHeartRateVariability.date), Math.round(p.dailyHeartRateVariability.averageHeartRateVariabilityMilliseconds)]) },
  { names: ['sleep'], load: async (db, a) => {
    const total = new Map()
    for (const { sleep } of await list(db, 'sleep', `sleep.interval.civil_end_time >= "${a}"`, ':reconcile')) {
      if (!sleep?.summary) continue
      // Natten hör till dagen man vaknar
      const day = localDay(sleep.interval, 'end')
      total.set(day, (total.get(day) ?? 0) + int(sleep.summary.minutesAsleep))
    }
    return [...total].map(([d, v]) => ['sleep', d, v])
  } },
]

function localDay(interval, edge) {
  const c = interval[edge === 'end' ? 'civilEndTime' : 'civilStartTime']
  if (c?.date) return iso(c.date)
  const offset = parseFloat(interval[`${edge}UtcOffset`] ?? '0') * 1000
  return new Date(Date.parse(interval[`${edge}Time`]) + offset).toISOString().slice(0, 10)
}

export async function syncGoogle(db, now = new Date()) {
  const today = dayOf(now)
  // Klockan kan ladda upp gamla dagar i efterhand, så de senaste 14 läses alltid om
  const from = addDays(today, db.kv('google_synced') ? -14 : -89)
  await accessToken(db)
  const errors = []
  for (const m of METRICS) {
    try {
      const rows = await m.load(db, from, addDays(today, 1))
      db.tx(() => {
        for (const n of m.names) db.run("DELETE FROM health WHERE source = 'google' AND metric = ? AND date >= ?", n, from)
        for (const [n, d, v] of rows) db.run("INSERT OR REPLACE INTO health VALUES ('google', ?, ?, ?)", n, d, v)
      })
    } catch (e) { errors.push(`${m.names[0]}: ${e.message}`) }
  }
  try {
    const points = await list(db, 'exercise', `exercise.interval.civil_start_time >= "${from}"`, ':reconcile')
    db.tx(() => {
      db.run("DELETE FROM workouts WHERE source = 'google' AND date >= ?", from)
      for (const { exercise: x, dataPointName } of points) {
        if (!x) continue
        const date = localDay(x.interval, 'start'), s = x.metricsSummary ?? {}
        const w = {
          id: dataPointName || x.interval.startTime, date, name: x.displayName || 'Aktivitet',
          start: Date.parse(x.interval.startTime), end: Date.parse(x.interval.endTime),
          km: s.distanceMillimeters ? Math.round(s.distanceMillimeters / 1e4) / 100 : null,
          hr: int(s.averageHeartRateBeatsPerMinute) || null, kcal: Math.round(int(s.caloriesKcal)) || null,
          volume: 0, sets: 0, prs: [], entries: [],
        }
        db.run("INSERT OR REPLACE INTO workouts VALUES ('google', ?, ?, ?)", w.id, date, JSON.stringify(w))
      }
    })
  } catch (e) { errors.push(`exercise: ${e.message}`) }
  if (errors.length) throw new Error('En del kunde inte hämtas. ' + errors.join(' · '))
  db.setKv('google_synced', today)
}
