// Google Health direkt från webbläsaren. Utan server finns ingen långlivad nyckel: inloggningen gäller
// ungefär en timme och ligger bara i flikens sessionStorage.
import { addDays } from './logic.js'

const API = 'https://health.googleapis.com/v4/users/me/dataTypes/'
const SCOPES = ['activity_and_fitness', 'sleep', 'health_metrics_and_measurements']
  .map(s => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`)
const KEY = 'dashboard-google', STATE = 'dashboard-google-state'

export const redirectUri = () => location.origin + location.pathname

export function startLogin(clientId) {
  const state = crypto.randomUUID()
  sessionStorage.setItem(STATE, state)
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPES.join(' '), state,
  })
}
/** Tar hand om svaret i adressfältet. null om sidan öppnades på vanligt sätt. */
export function finishLogin() {
  const p = new URLSearchParams(location.hash.slice(1))
  if (!p.has('state')) return null
  history.replaceState(null, '', location.pathname + '#installningar')
  const expected = sessionStorage.getItem(STATE)
  sessionStorage.removeItem(STATE)
  if (!expected || p.get('state') !== expected || !p.get('access_token')) return { error: 'Google-inloggningen avbröts. Försök igen.' }
  sessionStorage.setItem(KEY, JSON.stringify({ token: p.get('access_token'), expires: Date.now() + Number(p.get('expires_in')) * 1000 }))
  return {}
}
export function currentToken() {
  const t = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
  return t && t.expires > Date.now() + 60e3 ? t.token : null
}
export const forgetToken = () => sessionStorage.removeItem(KEY)

async function call(token, path, { query, body } = {}) {
  let res
  try {
    res = await fetch(API + path + (query ? '?' + new URLSearchParams(query) : ''), {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    })
  } catch { throw new Error('ingen kontakt med Google') }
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
const rollup = (token, type, from, to) => pages('rollupDataPoints', pageToken => call(token, `${type}/dataPoints:dailyRollUp`, {
  body: { range: { start: civil(from), end: civil(to) }, windowSizeDays: 1, ...(pageToken ? { pageToken } : {}) },
}))
const list = (token, type, filter, extra = '') => pages('dataPoints', pageToken => call(token, `${type}/dataPoints${extra}`, {
  query: { filter, ...(pageToken ? { pageToken } : {}) },
}))

function localDay(interval, edge) {
  const c = interval[edge === 'end' ? 'civilEndTime' : 'civilStartTime']
  if (c?.date) return iso(c.date)
  const offset = parseFloat(interval[`${edge}UtcOffset`] ?? '0') * 1000
  return new Date(Date.parse(interval[`${edge}Time`]) + offset).toISOString().slice(0, 10)
}

// Varje källa ger par [datum, värde]
const METRICS = {
  steps: async (t, a, b) => (await rollup(t, 'steps', a, b)).filter(p => p.steps).map(p => [iso(p.civilStartTime.date), int(p.steps.countSum)]),
  azm: async (t, a, b) => (await rollup(t, 'active-zone-minutes', a, b)).filter(p => p.activeZoneMinutes).map(({ activeZoneMinutes: z, civilStartTime: s }) =>
    [iso(s.date), int(z.sumInFatBurnHeartZone) + int(z.sumInCardioHeartZone) + int(z.sumInPeakHeartZone)]),
  weight: async (t, a, b) => (await rollup(t, 'weight', a, b)).filter(p => p.weight?.weightGramsAvg).map(p => [iso(p.civilStartTime.date), Math.round(p.weight.weightGramsAvg / 100) / 10]),
  rhr: async (t, a) => (await list(t, 'daily-resting-heart-rate', `daily_resting_heart_rate.date >= "${a}"`))
    .filter(p => p.dailyRestingHeartRate).map(p => [iso(p.dailyRestingHeartRate.date), int(p.dailyRestingHeartRate.beatsPerMinute)]),
  hrv: async (t, a) => (await list(t, 'daily-heart-rate-variability', `daily_heart_rate_variability.date >= "${a}"`))
    .filter(p => p.dailyHeartRateVariability?.averageHeartRateVariabilityMilliseconds)
    .map(p => [iso(p.dailyHeartRateVariability.date), Math.round(p.dailyHeartRateVariability.averageHeartRateVariabilityMilliseconds)]),
  sleep: async (t, a) => {
    const total = new Map()
    for (const { sleep } of await list(t, 'sleep', `sleep.interval.civil_end_time >= "${a}"`, ':reconcile')) {
      if (!sleep?.summary) continue
      const day = localDay(sleep.interval, 'end') // natten hör till dagen man vaknar
      total.set(day, (total.get(day) ?? 0) + int(sleep.summary.minutesAsleep))
    }
    return [...total]
  },
}
async function exercises(token, from) {
  const points = await list(token, 'exercise', `exercise.interval.civil_start_time >= "${from}"`, ':reconcile')
  return points.filter(p => p.exercise).map(({ exercise: x, dataPointName }) => {
    const s = x.metricsSummary ?? {}
    return {
      id: dataPointName || x.interval.startTime, date: localDay(x.interval, 'start'), name: x.displayName || 'Aktivitet', type: x.exerciseType ?? '',
      start: Date.parse(x.interval.startTime), end: Date.parse(x.interval.endTime),
      km: s.distanceMillimeters ? Math.round(s.distanceMillimeters / 1e4) / 100 : null,
      hr: int(s.averageHeartRateBeatsPerMinute) || null, kcal: Math.round(int(s.caloriesKcal)) || null,
      volume: 0, sets: 0, prs: [], entries: [],
    }
  })
}

/** Hämtar allt och ger en funktion som skriver in det i dokumentet. */
export async function fetchGoogle(token, synced, today) {
  // Klockan kan ladda upp gamla dagar i efterhand, så minst 14 dagar läses alltid om
  const oldest = addDays(today, -89), recent = addDays(today, -14)
  const from = !synced || synced < oldest ? oldest : synced < recent ? synced : recent
  const jobs = [...Object.entries(METRICS), ['exercise', exercises]]
  const results = await Promise.allSettled(jobs.map(([, load]) => load(token, from, addDays(today, 1))))
  return doc => {
    const errors = []
    results.forEach((r, i) => {
      const name = jobs[i][0]
      if (r.status === 'rejected') errors.push(`${name}: ${r.reason.message}`)
      else if (name === 'exercise') doc.workouts.google = [...doc.workouts.google.filter(w => w.date < from), ...r.value]
      else {
        const old = Object.entries(doc.health.google[name] ?? {}).filter(([d]) => d < from)
        doc.health.google[name] = Object.fromEntries([...old, ...r.value])
      }
    })
    doc.google.at = Date.now()
    doc.google.error = errors.length ? 'En del kunde inte hämtas. ' + errors.join(' · ') : null
    if (!errors.length) doc.google.synced = today
  }
}
