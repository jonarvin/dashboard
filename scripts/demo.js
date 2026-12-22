// Startar appen med påhittad data i minnet, så att du kan titta runt utan att ansluta något.
process.env.TZ ||= 'Europe/Stockholm'
const { openDb } = await import('../server/db.js')
const { createApp } = await import('../server/app.js')
const { storeState } = await import('../server/opengym.js')
const { addDays, dayOf } = await import('../server/logic.js')

const db = openDb(':memory:'), today = dayOf(new Date()), at = Date.now()
let seed = 7
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
const task = (title, due, time, repeat = '', done = null) => db.run('INSERT INTO tasks (title, due_date, due_time, repeat, anchor, done_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', title, due, time, repeat, due ? Number(due.slice(8)) : null, done, at)
task('Boka tandläkare', addDays(today, -2), null)
task('Tvätta träningskläder', today, '18:00', 'weekly')
task('Ringa mormor', today, '19:30')
task('Betala hyran', addDays(today, 6), '09:00', 'monthly')
task('Köp nya hörlurar', null, null)
task('Handla mat', today, null, '', at)
const habit = (name, kind, target, unit, week, start) => Number(db.run('INSERT INTO habits (name, kind, target, unit, per_week, start_date) VALUES (?, ?, ?, ?, ?, ?)', name, kind, target, unit, week, start).lastInsertRowid)
const log = (id, d, v) => db.run('INSERT INTO habit_logs VALUES (?, ?, ?)', id, d, v)
const read = habit('Läsa', 'do', 20, 'min', 7, addDays(today, -100)), stretch = habit('Stretcha', 'do', 1, '', 4, addDays(today, -100))
const avoid = habit('Avstå från frestelsen', 'avoid', 1, '', 7, addDays(today, -80))
for (let i = 1; i < 100; i++) {
  if (rnd() < .85 || i < 6) log(read, addDays(today, -i), i === 3 ? 25 : rnd() < .1 && i > 6 ? 10 : 20 + Math.round(rnd() * 20))
  if (rnd() < .6) log(stretch, addDays(today, -i), 1)
}
log(avoid, addDays(today, -23), 1); log(avoid, addDays(today, -61), 1)
for (let i = 0; i < 90; i++) {
  const d = addDays(today, -i), put = (m, v) => db.run("INSERT INTO health VALUES ('google', ?, ?, ?)", m, d, v)
  put('steps', Math.round(5000 + rnd() * 8000)); put('sleep', Math.round(380 + rnd() * 110))
  put('rhr', Math.round(55 + i / 25 + rnd() * 3)); put('hrv', Math.round(48 - i / 15 + rnd() * 8)); put('azm', Math.round(rnd() * 60))
}
const lifts = [['bench', 'Bänkpress', 60], ['squat', 'Knäböj', 80], ['dead', 'Marklyft', 100], ['row', 'Skivstångsrodd', 50]]
const workouts = []
for (let i = 84; i > 0; i -= i % 7 === 0 ? 2 : 3) {
  if (rnd() < .15) continue
  const d = addDays(today, -i), start = Date.parse(d + 'T16:30:00Z')
  workouts.push({ id: `w${i}`, d, start, end: start + (50 + rnd() * 25) * 60e3, name: i % 2 ? 'Överkropp' : 'Underkropp', prs: rnd() < .25 ? ['bench'] : [],
    entries: lifts.map(([id, , w]) => ({ id, sets: [0, 1, 2].map(() => ({ w: Math.round((w + (84 - i) / 6 + rnd() * 5) / 2.5) * 2.5, r: 5 + Math.round(rnd() * 3), done: true })) })) })
}
storeState(db, { unit: 'kg', workouts, customEx: lifts.map(([id, n]) => ({ id, n })), bodyweight: Array.from({ length: 13 }, (_, i) => ({ d: addDays(today, -84 + i * 7), w: 81.5 - i * .15 })) })

const port = Number(process.env.PORT) || 3000
createApp({ db }).server.listen(port, '127.0.0.1', () => console.log(`Demo med påhittad data: http://localhost:${port}`))
