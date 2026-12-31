// Attrappens svar följer Googles publicerade discovery-schema (health v4).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchGoogle } from '../docs/google.js'
import { empty } from '../docs/model.js'

const day = { year: 2026, month: 12, day: 21 }, seen = []
let failSteps = false
const interval = (s, e, d) => ({ startTime: s, endTime: e, startUtcOffset: '3600s', endUtcOffset: '3600s', ...(d ? { civilEndTime: { date: d } } : {}) })
globalThis.fetch = async (u, o) => {
  const url = new URL(u), type = url.pathname.split('/')[5]
  seen.push({ type, filter: url.searchParams.get('filter'), body: o.body && JSON.parse(o.body), auth: o.headers.authorization })
  const at = date => ({ civilStartTime: { date } })
  if (type === 'steps' && failSteps) return Response.json({ error: { message: 'scope saknas' } }, { status: 403 })
  return Response.json({
    steps: JSON.parse(o.body ?? '{}').pageToken
      ? { rollupDataPoints: [{ ...at({ ...day, day: 20 }), steps: { countSum: '4000' } }] }
      : { rollupDataPoints: [{ ...at(day), steps: { countSum: '8123' } }], nextPageToken: 'p2' },
    'active-zone-minutes': { rollupDataPoints: [{ ...at(day), activeZoneMinutes: { sumInFatBurnHeartZone: '10', sumInCardioHeartZone: '12' } }] },
    weight: { rollupDataPoints: [{ ...at(day), weight: { weightGramsAvg: 80449 } }] },
    'daily-resting-heart-rate': { dataPoints: [{ dailyRestingHeartRate: { date: day, beatsPerMinute: '54' } }] },
    sleep: { dataPoints: [
      { sleep: { interval: interval('2026-12-20T22:00:00Z', '2026-12-21T05:30:00Z', day), summary: { minutesAsleep: '420' } } },
      { sleep: { interval: interval('2026-12-20T22:45:00Z', '2026-12-20T23:30:00Z'), summary: { minutesAsleep: '20' } } }] },
    exercise: { dataPoints: [{ dataPointName: 'x/1', exercise: { exerciseType: 'RUNNING', displayName: 'Löpning', interval: interval('2026-12-21T07:00:00Z', '2026-12-21T07:30:00Z'), metricsSummary: { distanceMillimeters: 5012000, averageHeartRateBeatsPerMinute: '151', caloriesKcal: 380.4 } } }] },
  }[type] ?? {})
}

test('hämtar sidor, sömn per uppvakningsdag, pass och enheter', async () => {
  const d = empty('2026-12-22')
  d.health.google.steps = { '2026-01-01': 5, '2026-12-19': 9 }
  ;(await fetchGoogle('tok', null, '2026-12-22'))(d)
  assert.deepEqual(d.health.google, { steps: { '2026-01-01': 5, '2026-12-21': 8123, '2026-12-20': 4000 }, azm: { '2026-12-21': 22 },
    weight: { '2026-12-21': 80.4 }, rhr: { '2026-12-21': 54 }, hrv: {}, sleep: { '2026-12-21': 440 } })
  const w = d.workouts.google[0]
  assert.deepEqual([w.km, w.hr, w.kcal, w.date, w.type], [5.01, 151, 380, '2026-12-21', 'RUNNING'])
  assert.equal(d.google.synced, '2026-12-22')
  assert.ok(seen.every(s => s.auth === 'Bearer tok'))
  assert.equal(seen.find(s => s.type === 'exercise').filter, 'exercise.interval.civil_start_time >= "2026-09-24"')
})

test('läser från senaste synken, minst 14 dagar, och ett fel stoppar inte resten', async () => {
  const from = async synced => { seen.length = 0; const f = await fetchGoogle('t', synced, '2026-12-22'); return [seen.find(s => s.type === 'steps').body.range.start.date, f] }
  assert.deepEqual((await from('2026-12-21'))[0], { year: 2026, month: 12, day: 8 })
  assert.deepEqual((await from('2026-11-10'))[0], { year: 2026, month: 11, day: 10 })
  failSteps = true
  const d = empty('2026-12-22')
  ;(await from(null))[1](d)
  assert.match(d.google.error, /steps: scope saknas/)
  assert.equal(d.google.synced, null)
  assert.equal(d.health.google.rhr['2026-12-21'], 54)
})
