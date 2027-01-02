import test from 'node:test'
import assert from 'node:assert/strict'
import { habitStats, hoursSlept, nextDue, weekStart } from '../docs/logic.js'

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
  assert.deepEqual(s, { streak: 2, best: 2, lost: 0, streakUnit: 'veckor', thisWeek: 1 })
  assert.equal(weekStart('2026-12-20'), '2026-12-14')
})

test('sömn räknas över midnatt', () => {
  assert.deepEqual([hoursSlept('23:15', '06:45'), hoursSlept('00:30', '08:00'), hoursSlept('22:00', '22:00')], [7.5, 7.5, 0])
})
