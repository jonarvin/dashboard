import test from 'node:test'
import assert from 'node:assert/strict'
import { habitStats, nextDue, weekStart, breath } from '../docs/logic.js'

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


test('andningsövning: steg, nivå, nedräkning och slut', () => {
  const steps = [['in', 4, 1], ['ut', 6, 0]], at = ms => breath(steps, 2, ms)
  assert.deepEqual(at(0), { done: false, text: 'in', left: 4, level: 0, rounds: 2 })
  assert.deepEqual([at(3999).left, at(4000).text, at(4000).left, at(4000).level], [1, 'ut', 6, 1])
  assert.ok(Math.abs(at(7000).level - .5) < 1e-9)
  assert.deepEqual([at(10_000).text, at(10_000).rounds, at(19_999).done, at(20_000).done], ['in', 1, false, true])
})
