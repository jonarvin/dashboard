import test from 'node:test'
import assert from 'node:assert/strict'
import { exerciseSeries, habitStats, mergeWorkouts, nextDue, normalizeWorkout, weekStart } from '../server/logic.js'

test('återkommande uppgifter', () => {
  assert.equal(nextDue('2026-12-22', 'daily', '2026-12-22'), '2026-12-23')
  assert.equal(nextDue('2026-12-01', 'daily', '2026-12-22'), '2026-12-23')
  assert.equal(nextDue('2026-12-25', 'daily', '2026-12-22'), '2026-12-26')
  assert.equal(nextDue('2026-12-18', 'weekdays', '2026-12-18'), '2026-12-21')
  assert.equal(nextDue('2026-12-10', 'weekly', '2026-12-22'), '2026-12-24')
  assert.equal(nextDue('2027-01-31', 'monthly', '2027-01-31'), '2027-02-28')
  assert.equal(nextDue('2027-02-28', 'monthly', '2027-02-28', 31), '2027-03-31')
  assert.equal(nextDue('2026-12-31', 'monthly', '2026-12-31'), '2027-01-31')
})

const T = '2026-12-22' // tisdag
const logs = (...days) => new Map(days.map(d => [d, 1]))

test('daglig vana: dagen i dag bryter inte sviten', () => {
  const h = { kind: 'do', target: 1, per_week: 7 }
  assert.equal(habitStats(h, logs('2026-12-20', '2026-12-21'), T).streak, 2)
  assert.equal(habitStats(h, logs('2026-12-20', '2026-12-21', T), T).streak, 3)
  assert.equal(habitStats(h, logs('2026-12-19', '2026-12-20'), T).streak, 0)
  assert.equal(habitStats(h, logs('2026-12-01', '2026-12-02', '2026-12-03', T), T).best, 3)
  assert.equal(habitStats({ ...h, target: 20 }, new Map([[T, 19]]), T).streak, 0)
})

test('veckomål räknas i veckor', () => {
  const s = habitStats({ kind: 'do', target: 1, per_week: 2 }, logs('2026-12-08', '2026-12-10', '2026-12-15', '2026-12-20', T), T)
  assert.deepEqual(s, { streak: 2, best: 2, streakUnit: 'veckor', thisWeek: 1 })
  assert.equal(weekStart('2026-12-20'), '2026-12-14')
})

test('avstå: räknar från start eller senaste återfall', () => {
  const h = { kind: 'avoid', start_date: '2026-12-01' }
  assert.equal(habitStats(h, new Map(), T).streak, 21)
  const s = habitStats(h, logs('2026-12-15'), T)
  assert.equal(s.streak, 7); assert.equal(s.best, 14)
  assert.equal(habitStats(h, logs(T), T).streak, 0)
})

const raw = {
  id: 'w1', d: '2026-12-20', start: 1e12, end: 1e12 + 36e5, name: 'Push', prs: ['0025'],
  entries: [{ id: '0025', sets: [
    { w: 40, r: 10, done: true, warmup: true }, { w: 80, r: 6, done: true }, { w: 90, r: 5, done: false },
    { done: true, w: 14, r: 16, sides: { L: { w: 14, r: 10, done: true }, R: { w: 12.5, r: 6, done: true } } },
  ] }],
}
test('openGym-pass: bara avklarade arbetsset, varje sida för sig', () => {
  const w = normalizeWorkout(raw, 'kg')
  assert.equal(w.volume, 80 * 6 + 14 * 10 + 12.5 * 6)
  assert.equal(w.sets, 3)
  assert.equal(normalizeWorkout({ ...raw, vol: 100 }, 'lb').volume, 45)
  assert.equal(normalizeWorkout({ id: 1 }), null)
  const [x] = exerciseSeries([w], () => 'Bänkpress')
  assert.deepEqual(x.points, [{ date: '2026-12-20', value: 96 }])
})

test('samma pass från klocka och openGym räknas en gång', () => {
  const g = { source: 'opengym', date: T, start: 0 + 1000, end: 3_600_000 }
  const out = mergeWorkouts([g], [
    { source: 'google', date: T, start: 60_000, end: 3_500_000, hr: 120 },
    { source: 'google', date: T, start: 9e6, end: 10e6, hr: 140 }])
  assert.equal(out.length, 2)
  assert.equal(out.find(w => w.source === 'opengym').hr, 120)
})
