import test from 'node:test'
import assert from 'node:assert/strict'
import { actions as a, empty, parseBackup, view } from '../docs/model.js'
import { atRisk, milestone, missCost, strokeHit, strokePath } from '../docs/logic.js'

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
  a.log(d, T, 5, T, 25)
  assert.deepEqual([h().streak, h().unit, h().logs[T]], [1, 'min', 25])
  a.log(d, T, 5, T, 0)
  assert.equal(h().streak, 0)
  assert.throws(() => a.log(d, T, 5, '2027-01-01', 1))
})

test('träning: bockas för hand', () => {
  const d = empty(T)
  assert.deepEqual([view(d, T).gym.name, view(d, T).gym.thisWeek, view(d, T).gym.per_week], ['Träning', 0, 3])
  a.log(d, T, 1, T, 1)
  assert.equal(view(d, T).gym.thisWeek, 1)
  a.log(d, T, 1, T, 0)
  assert.deepEqual(d.habits[0].logs, {})
})

test('sömn: tid, mål och ta bort', () => {
  const d = empty(T), s = () => view(d, T).sleep
  a.setSleep(d, T, 4, '2026-12-29', 450)
  a.setSleep(d, T, 4, '2026-12-30', 300)
  assert.deepEqual([s().logs['2026-12-29'], s().streak, s().lost], [7.5, 0, 1]) // 5 h räcker inte
  a.setSleep(d, T, 4, '2026-12-30', 450)
  a.setSleep(d, T, 4, T, 350)
  assert.deepEqual([s().streak, atRisk(s(), T, 20)], [2, false])
  a.setSleep(d, T, 4, T, 420)
  assert.equal(s().streak, 3)
  a.setSleep(d, T, 4, '2026-12-30', null)
  assert.equal('2026-12-30' in s().logs, false)
  for (const bad of [0, 1441, 7.5, NaN]) assert.throws(() => a.setSleep(d, T, 4, T, bad), /Sömntiden/)
  assert.throws(() => a.setSleep(d, T, 4, '2027-01-01', 420))
  assert.throws(() => a.setSleep(d, T, 2, T, 420))
})

// Ett dokument som version 2 av sidan sparade det
const v2 = () => ({ v: 2, nextId: 4, tasks: [], backupDay: T, habits: [
  { id: 1, name: 'Gym', kind: 'gym', target: 1, unit: '', per_week: 3, start_date: '2026-12-01', archived: false, logs: { '2026-12-22': 1, '2026-12-23': 0 }, types: { '2026-12-22': ['Ben', 'Överkropp', 'Kondition'] } },
  { id: 2, name: 'Läsa', kind: 'do', target: 1, unit: '', per_week: 7, start_date: '2026-12-01', archived: false, logs: { '2026-12-30': 1 } },
  { id: 3, name: 'X', kind: 'avoid', target: 1, unit: '', per_week: 7, start_date: '2026-12-25', archived: false, logs: { '2026-12-30': 1, [T]: 0 } }],
health: { google: {}, opengym: { weight: { '2026-12-28': 80.4 } } }, workouts: { google: [], opengym: [{ id: 'w', date: '2026-12-21', entries: [] }, { id: 'v', date: '2026-12-23', entries: [] }] },
names: {}, opengymAt: 1, google: { clientId: '', at: null, error: null, synced: null } })

test('från version 2: inga bockar försvinner när openGym tas bort', () => {
  const d = parseBackup(JSON.stringify(v2()), T), [gym, read, avoid, med, sleep] = d.habits
  assert.deepEqual([gym.name, gym.logs, gym.types], ['Träning', { '2026-12-21': 1, '2026-12-22': 1 }, { '2026-12-22': ['Styrka', 'Kondition'] }])
  assert.deepEqual([read.logs, avoid.logs], [v2().habits[1].logs, v2().habits[2].logs])
  assert.deepEqual([med.id, med.name, sleep.id, sleep.kind, d.nextId, d.v, d.notes], [4, 'Meditation', 5, 'sleep', 6, 5, []])
  for (const k of ['health', 'workouts', 'google', 'names', 'opengymAt']) assert.equal(k in d, false)
  assert.deepEqual(parseBackup(JSON.stringify(d), T), d) // konverteras bara en gång
  const own = v2(); own.habits[1].name = 'Meditera'
  assert.equal(parseBackup(JSON.stringify(own), T).habits.length, 4)
})

test('säkerhetskopia går runt och skräp avvisas', () => {
  const d = empty(T)
  a.log(d, T, 1, T, 1)
  assert.deepEqual(parseBackup(JSON.stringify(d), T), d)
  for (const bad of ['x', 'null', '{}', '{"v":2,"habits":[]}']) assert.throws(() => parseBackup(bad), /säkerhetskopia/)
})

const avoid = (d, today) => { const h = view(d, today).habits.find(x => x.kind === 'avoid'); return [h.streak, h.best] }
test('avstå: varje klarad dag bockas i', () => {
  const d = empty(T)
  a.addHabit(d, T, { name: 'X', kind: 'avoid', start_date: '2026-12-28' })
  assert.deepEqual(avoid(d, T), [3, 3]) // 28, 29, 30; i dag bockas i för hand
  a.log(d, T, 5, T, 1)
  assert.deepEqual(avoid(d, T), [4, 4])
  assert.deepEqual(avoid(d, '2027-01-01'), [4, 4]) // väntar på dagens bock
  assert.deepEqual(avoid(d, '2027-01-02'), [0, 4]) // en dag utan bock bryter
  a.log(d, '2027-01-02', 5, '2027-01-01', 1) // går att bocka i efteråt
  assert.deepEqual(avoid(d, '2027-01-02'), [5, 5])
})

test('data från förra versionen: återfall blir obockade dagar', () => {
  const old = { ...v2(), v: 1 }
  old.habits.splice(2, 1, { id: 3, name: 'X', kind: 'avoid', target: 1, unit: '', per_week: 7, start_date: '2026-12-25', archived: false, logs: { '2026-12-28': 1 } })
  const d = parseBackup(JSON.stringify(old), T)
  assert.deepEqual(Object.keys(d.habits[2].logs), ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-29', '2026-12-30'])
  assert.deepEqual(avoid(d, T), [2, 3])
  assert.deepEqual(parseBackup(JSON.stringify(d), '2027-01-05'), d) // konverteras bara en gång
})

test('milstolpar', () => {
  assert.deepEqual([0, 6, 7, 29, 30, 100, 364, 365, 800].map(n => Object.values(milestone(n))),
    [[0, 7], [0, 7], [7, 30], [7, 30], [30, 100], [100, 200], [200, 365], [365, 730], [730, 1095]])
})

test('träningslogg: typer per dag, följer med bocken ', () => {
  const d = empty(T)
  a.log(d, T, 1, T, 1)
  a.gymType(d, T, 1, T, 'Kondition'); a.gymType(d, T, 1, T, 'Styrka')
  assert.deepEqual(view(d, T).gym.types[T], ['Styrka', 'Kondition'])
  a.gymType(d, T, 1, T, 'Kondition')
  assert.deepEqual(view(d, T).gym.types[T], ['Styrka'])
  a.log(d, T, 1, T, 0)
  assert.equal(view(d, T).gym.types[T], undefined)
  assert.throws(() => a.gymType(d, T, 1, T, 'Annat'))
})

test('avstå: klarat, missat och tomt', () => {
  const d = empty(T), mark = (v, date = T) => a.markAvoid(d, T, 5, date, v)
  a.addHabit(d, T, { name: 'X', kind: 'avoid', start_date: '2026-12-28' })
  const h = () => view(d, T).habits.find(x => x.id === 5)
  mark(1); assert.deepEqual([...avoid(d, T), h().lost], [4, 4, 0])
  assert.deepEqual(missCost(h(), T, T), { before: 3, after: 0 }) // dagen i dag är inte vunnen än
  assert.deepEqual(missCost(h(), T, '2026-12-29'), { before: 4, after: 2 })
  mark(0); assert.deepEqual([...avoid(d, T), h().lost], [0, 3, 3]) // missat i dag bryter direkt
  mark(null); assert.deepEqual([T in d.habits[4].logs, ...avoid(d, T)], [false, 3, 3])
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

test('block: samma sida skrivs över, tom sida försvinner, nyast först', () => {
  const d = empty(T), texts = () => view(d, T).notes.map(n => n.text)
  a.saveNote(d, T, { id: 'a', text: 'Hej', created: 1 })
  a.saveNote(d, T, { id: 'b', text: 'Ny', created: 2 })
  a.saveNote(d, T, { id: 'a', text: 'Hej då', created: 9 })
  assert.deepEqual([texts(), d.notes[0].created], [['Ny', 'Hej då'], 1])
  assert.deepEqual(parseBackup(JSON.stringify(d), T), d)
  a.saveNote(d, T, { id: 'a', text: ' \n', created: 1 })
  assert.deepEqual(texts(), ['Ny'])
  assert.throws(() => parseBackup(JSON.stringify({ ...d, notes: [{}] }), T), /säkerhetskopia/)
})

test('block: teckningar sparas, räknas som innehåll och följer med i kopian', () => {
  const d = empty(T), strokes = [{ c: 'red', w: 7, p: [1, 2, 3, 4.5] }]
  a.saveNote(d, T, { id: 'a', text: '', created: 1, strokes })
  assert.deepEqual(view(d, T).notes[0].strokes, strokes)
  assert.deepEqual(parseBackup(JSON.stringify(d), T), d)
  const old = structuredClone(d); delete old.notes[0].strokes // sparad innan man kunde rita
  assert.equal(parseBackup(JSON.stringify(old), T).notes.length, 1)
  for (const s of [{ c: 'x', w: 1, p: [1, 2] }, { c: 'red', w: 1, p: ['a', 2] }, null]) assert.throws(() => parseBackup(JSON.stringify({ ...d, notes: [{ ...d.notes[0], strokes: [s] }] }), T), /säkerhetskopia/)
  a.saveNote(d, T, { id: 'a', text: '', created: 1, strokes: [] })
  assert.equal(d.notes.length, 0)
})

test('streck: suddgummit träffar mellan punkterna', () => {
  const s = { w: 4, p: [0, 0, 100, 0] }
  assert.deepEqual([strokeHit(s, 50, 10, 10), strokeHit(s, 50, 20, 10), strokeHit({ w: 4, p: [5, 5] }, 6, 6, 1)], [true, false, true])
  assert.equal(strokePath([5, 5]), 'M5 5h.1')
})

test('från version 4: pass och sömn från klockan blir kvar när Google tas bort', () => {
  const d = { ...empty(T), v: 4, google: { clientId: 'x', at: 1, error: null, synced: T }, health: { google: { steps: { [T]: 9 }, sleep: { '2026-12-29': 450, '2026-12-30': 300, [T]: 0 } } },
    workouts: { google: [['WEIGHTS', '2026-12-28'], ['WALKING', '2026-12-29'], ['RUNNING', '2026-12-30']].map(([type, date]) => ({ type, date })) } }
  d.habits[0].logs = { '2026-12-30': 0, [T]: 1 }
  d.habits[3].logs = { '2026-12-30': 8 }
  const n = parseBackup(JSON.stringify(d), T)
  assert.deepEqual(n.habits[0].logs, { '2026-12-28': 1, [T]: 1 }) // promenad och eget nej räknas inte
  assert.deepEqual(n.habits[3].logs, { '2026-12-29': 7.5, '2026-12-30': 8 }) // egen tid vinner
  assert.deepEqual([n.v, n.health, n.workouts, n.google], [5, undefined, undefined, undefined])
})
