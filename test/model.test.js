import test from 'node:test'
import assert from 'node:assert/strict'
import { actions as a, empty, parseBackup, view } from '../docs/model.js'
import { atRisk, milestone, missCost } from '../docs/logic.js'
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
  assert.deepEqual(parseBackup(JSON.stringify(d), T), d)
  for (const bad of ['x', 'null', '{}', JSON.stringify(gymExport)]) assert.throws(() => parseBackup(bad), /säkerhetskopia/)
})

const avoid = (d, today) => { const h = view(d, today).habits.find(x => x.kind === 'avoid'); return [h.streak, h.best] }
test('avstå: varje klarad dag bockas i', () => {
  const d = empty(T)
  a.addHabit(d, T, { name: 'X', kind: 'avoid', start_date: '2026-12-28' })
  assert.deepEqual(avoid(d, T), [3, 3]) // 28, 29, 30; i dag bockas i för hand
  a.log(d, T, 3, T, 1)
  assert.deepEqual(avoid(d, T), [4, 4])
  assert.deepEqual(avoid(d, '2027-01-01'), [4, 4]) // väntar på dagens bock
  assert.deepEqual(avoid(d, '2027-01-02'), [0, 4]) // en dag utan bock bryter
  a.log(d, '2027-01-02', 3, '2027-01-01', 1) // går att bocka i efteråt
  assert.deepEqual(avoid(d, '2027-01-02'), [5, 5])
})

test('data från förra versionen: återfall blir obockade dagar', () => {
  const old = { ...empty(T), v: 1 }
  old.habits.push({ id: 3, name: 'X', kind: 'avoid', target: 1, unit: '', per_week: 7, start_date: '2026-12-25', archived: false, logs: { '2026-12-28': 1 } })
  const d = parseBackup(JSON.stringify(old), T)
  assert.deepEqual(Object.keys(d.habits[2].logs), ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-29', '2026-12-30'])
  assert.deepEqual(avoid(d, T), [2, 3])
  assert.deepEqual(parseBackup(JSON.stringify(d), '2027-01-05'), d) // konverteras bara en gång
})

test('milstolpar', () => {
  assert.deepEqual([0, 6, 7, 29, 30, 100, 364, 365, 800].map(n => Object.values(milestone(n))),
    [[0, 7], [0, 7], [7, 30], [7, 30], [30, 100], [100, 200], [200, 365], [365, 730], [730, 1095]])
})

test('gymlogg: typer per dag, följer med bocken och syns bland passen', () => {
  const d = empty(T)
  a.log(d, T, 1, T, 1)
  a.gymType(d, T, 1, T, 'Kondition'); a.gymType(d, T, 1, T, 'Ben')
  assert.deepEqual(view(d, T).gymTypes[T], ['Ben', 'Kondition'])
  a.gymType(d, T, 1, T, 'Kondition')
  storeExport(d, gymExport)
  a.gymType(d, T, 1, '2026-12-28', 'Överkropp')
  assert.deepEqual(view(d, T).workouts.map(w => [w.date, w.name, w.types]), [[T, 'Gym', ['Ben']], ['2026-12-28', 'Push', ['Överkropp']]])
  a.log(d, T, 1, T, 0)
  assert.equal(view(d, T).gymTypes[T], undefined)
  assert.throws(() => a.gymType(d, T, 1, T, 'Annat'))
})

test('avstå: klarat, missat och tomt', () => {
  const d = empty(T), mark = (v, date = T) => a.markAvoid(d, T, 3, date, v)
  a.addHabit(d, T, { name: 'X', kind: 'avoid', start_date: '2026-12-28' })
  const h = () => view(d, T).habits.find(x => x.id === 3)
  mark(1); assert.deepEqual([...avoid(d, T), h().lost], [4, 4, 0])
  assert.deepEqual(missCost(h(), T, T), { before: 3, after: 0 }) // dagen i dag är inte vunnen än
  assert.deepEqual(missCost(h(), T, '2026-12-29'), { before: 4, after: 2 })
  mark(0); assert.deepEqual([...avoid(d, T), h().lost], [0, 3, 3]) // missat i dag bryter direkt
  mark(null); assert.deepEqual([T in d.habits[2].logs, ...avoid(d, T)], [false, 3, 3])
  mark(0, '2026-12-29'); assert.deepEqual(avoid(d, T), [1, 1]) // i dag är tom, den 30:e är kvar
  assert.deepEqual(missCost(h(), T, '2026-12-28'), { before: 1, after: 1 })
  assert.throws(() => mark(1, '2027-01-01'))
  assert.throws(() => mark(2))
  assert.throws(() => a.markAvoid(d, T, 1, T, 1))
})

test('tappad svit och svit i fara', () => {
  const d = empty(T), get = id => view(d, T).habits.find(x => x.id === id)
  for (const x of ['2026-12-27', '2026-12-28', '2026-12-29']) a.log(d, T, 2, x, 1)
  assert.deepEqual([get(2).streak, get(2).lost], [0, 3])
  a.log(d, T, 2, '2026-12-30', 1)
  assert.deepEqual([get(2).lost, atRisk(get(2), T, 17), atRisk(get(2), T, 18)], [0, false, true])
  a.log(d, T, 2, T, 1)
  assert.equal(atRisk(get(2), T, 23), false)
  // Gym 3 ggr/vecka. T är torsdag: fyra dagar kvar med i dag
  for (const x of ['2026-12-21', '2026-12-22', '2026-12-23']) a.log(d, T, 1, x, 1)
  assert.equal(atRisk(get(1), T, 12), false)
  assert.equal(atRisk(view(d, '2027-01-01').habits.find(x => x.id === 1), '2027-01-01', 12), true)
})
