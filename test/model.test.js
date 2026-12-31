import test from 'node:test'
import assert from 'node:assert/strict'
import { actions as a, empty, parseBackup, view } from '../docs/model.js'
import { parseExport, storeExport } from '../docs/opengym.js'

const T = '2026-12-31' // torsdag

test('uppgifter: bocka av återkommande och ångra', () => {
  const d = empty(T)
  a.addTask(d, T, { title: 'Vattna', due_date: T, repeat: 'daily' })
  a.toggleTask(d, T, d.tasks[0].id, true)
  const s = () => view(d, T).tasks.map(t => [t.due_date, !!t.done_at])
  assert.deepEqual(s(), [[T, true], ['2027-01-01', false]])
  a.toggleTask(d, T, d.tasks[1].id, false)
  assert.deepEqual(s(), [[T, false]])
  assert.throws(() => a.addTask(d, T, { title: ' ' }))
  assert.throws(() => a.addTask(d, T, { title: 'x', due_date: '2026-02-30' }))
})

test('vanor: logga, nollställ, enhet, framtida datum', () => {
  const d = empty(T)
  a.addHabit(d, T, { name: 'Läsa bok', kind: 'do', target: '20', unit: 'min', per_week: '7' })
  const h = () => view(d, T).habits.find(x => x.name === 'Läsa bok')
  a.log(d, T, 3, T, 25)
  assert.deepEqual([h().streak, h().unit, h().logs[T]], [1, 'min', 25])
  a.log(d, T, 3, T, 0)
  assert.equal(h().streak, 0)
  assert.throws(() => a.log(d, T, 3, '2027-01-01', 1))
})

const gymExport = { unit: 'kg', bodyweight: [{ d: '2026-12-28', w: 80.4 }], customEx: [{ id: 'c1', n: 'Egen press' }],
  workouts: [{ id: 'w1', d: '2026-12-28', name: 'Push', prs: ['c1'], entries: [{ id: 'c1', sets: [{ w: 60, r: 5, done: true }] }] }] }

test('gym: finns från start, bockas för hand och av riktiga styrkepass', () => {
  const d = empty(T)
  assert.deepEqual([view(d, T).gym.thisWeek, view(d, T).gym.per_week], [0, 3])
  a.log(d, T, 1, T, 1)
  storeExport(d, gymExport)
  d.workouts.google = [
    { id: 'g', type: 'WEIGHTS', date: '2026-12-29', name: 'Styrka', prs: [], entries: [] },
    { id: 'p', type: 'WALKING', date: '2026-12-30', name: 'Promenad', prs: [], entries: [] }]
  let v = view(d, T)
  assert.equal(v.gym.thisWeek, 3) // promenaden räknas inte
  assert.deepEqual([...v.gymDays].sort(), ['2026-12-28', '2026-12-29', T])
  a.log(d, T, 1, '2026-12-28', 0) // eget nej vinner över passet
  assert.equal(view(d, T).gym.thisWeek, 2)
  a.log(d, T, 1, '2026-12-28', 1)
  v = view(d, T)
  assert.equal(v.gym.thisWeek, 3)
  assert.deepEqual([v.exercises[0].name, v.exercises[0].points[0].value, v.workouts.find(w => w.id === 'w1').prs[0], v.health.weight['2026-12-28']], ['Egen press', 70, 'Egen press', 80.4])
})

test('import: ny ersätter, fel fil avvisas', () => {
  const d = empty(T)
  storeExport(d, gymExport); storeExport(d, gymExport)
  assert.equal(d.workouts.opengym.length, 1)
  assert.throws(() => parseExport('PK\x03\x04'), /zip/)
  assert.throws(() => parseExport('{"foo":1}'), /träningspass/)
})

test('säkerhetskopia går runt och skräp avvisas', () => {
  const d = empty(T)
  a.log(d, T, 1, T, 1)
  assert.deepEqual(parseBackup(JSON.stringify(d)), d)
  for (const bad of ['x', 'null', '{}', JSON.stringify(gymExport)]) assert.throws(() => parseBackup(bad), /säkerhetskopia/)
})
