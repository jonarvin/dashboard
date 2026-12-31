// All data är ett enda dokument. Här finns reglerna för hur det ändras och visas, utan webbläsarberoenden.
import { addDays, diffDays, exerciseSeries, habitStats, isDate, isTime, mergeWorkouts, nextDue } from './logic.js'

const REPEATS = ['', 'daily', 'weekdays', 'weekly', 'monthly']
const GYM = new Set(['STRENGTH_TRAINING', 'FUNCTIONAL_STRENGTH_TRAINING', 'WEIGHTS', 'WEIGHTLIFTING', 'OLYMPIC_WEIGHTLIFTING',
  'WEIGHT_MACHINES', 'FREE_WEIGHTS', 'POWERLIFTING', 'BODY_WEIGHT', 'CIRCUIT_TRAINING', 'CROSSFIT'])

export const GYM_TYPES = ['Ben', 'Överkropp', 'Kondition']

export const empty = today => ({
  v: 2, nextId: 3, tasks: [], backupDay: today, // senaste kopian, eller första dagen
  habits: [
    { id: 1, name: 'Gym', kind: 'gym', target: 1, unit: '', per_week: 3, start_date: today, archived: false, logs: {} },
    { id: 2, name: 'Läsa', kind: 'do', target: 1, unit: '', per_week: 7, start_date: today, archived: false, logs: {} },
  ],
  health: { google: {}, opengym: {} }, workouts: { google: [], opengym: [] }, names: {}, opengymAt: null,
  google: { clientId: '', at: null, error: null, synced: null },
})

/** Fyller i alla dagar från och med start till och med i går. */
const heldSince = (start, today) => {
  const logs = {}
  for (let d = start; d < today; d = addDays(d, 1)) logs[d] = 1
  return logs
}
/** v1 sparade återfall för "avstå"-vanor. Nu sparas dagarna man klarat. */
export function migrate(d, today) {
  if (d.v !== 1) return d
  for (const h of d.habits) {
    if (h.kind !== 'avoid') continue
    const slips = h.logs
    h.logs = Object.fromEntries(Object.entries(heldSince(h.start_date, today)).filter(([day]) => !slips[day]))
    h.per_week = 7
  }
  d.v = 2
  return d
}

export function parseBackup(text, today) {
  let d
  try { d = JSON.parse(text) } catch { throw new Error('Filen är inte en säkerhetskopia.') }
  const ok = [1, 2].includes(d?.v) && Number.isInteger(d.nextId) && Array.isArray(d.tasks) && Array.isArray(d.habits) &&
    d.habits.every(h => h.logs) && d.health?.google && d.health.opengym && Array.isArray(d.workouts?.google) &&
    Array.isArray(d.workouts.opengym) && d.names && d.google
  if (!ok) throw new Error('Filen är inte en säkerhetskopia.')
  return migrate(d, today)
}

const text = (v, max, name) => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} saknas.`)
  return v.trim().slice(0, max)
}
const optional = (v, ok, name) => {
  if (v == null || v === '') return null
  if (!ok(v)) throw new Error(`${name} är ogiltigt.`)
  return v
}
const find = (list, id) => list.find(x => x.id === id) ?? (() => { throw new Error('Finns inte längre.') })()

function taskFields(b, today) {
  const due = optional(b.due_date, isDate, 'Datumet'), time = optional(b.due_time, isTime, 'Klockslaget'), repeat = b.repeat ?? ''
  if (!REPEATS.includes(repeat)) throw new Error('Upprepningen är ogiltig.')
  // Klockslag eller upprepning utan datum betyder från och med i dag
  const date = due ?? (time || repeat ? today : null)
  return { title: text(b.title, 300, 'Titeln'), notes: String(b.notes ?? '').slice(0, 5000), due_date: date, due_time: time, repeat, anchor: date ? Number(date.slice(8)) : null }
}
function habitFields(b, today) {
  if (!['do', 'avoid', 'gym'].includes(b.kind)) throw new Error('Typen är ogiltig.')
  const target = b.kind === 'do' ? Number(b.target ?? 1) : 1, perWeek = b.kind === 'avoid' ? 7 : Number(b.per_week ?? 7)
  if (!(target > 0 && target < 1e6)) throw new Error('Målet ska vara större än noll.')
  if (!Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) throw new Error('Dagar per vecka ska vara 1 till 7.')
  const start = optional(b.start_date, isDate, 'Startdatumet') ?? today
  if (start > today) throw new Error('Startdatumet kan inte ligga i framtiden.')
  if (diffDays(start, today) > 3650) throw new Error('Startdatumet ligger för långt bak.')
  return { name: text(b.name, 100, 'Namnet'), kind: b.kind, target, unit: b.kind === 'do' ? String(b.unit ?? '').trim().slice(0, 20) : '', per_week: perWeek, start_date: start }
}

/** Alla ändringar användaren kan göra: (dokument, i dag, argument) */
export const actions = {
  addTask(d, today, b) { d.tasks.push({ id: d.nextId++, ...taskFields(b, today), done_at: null, parent_id: null }) },
  editTask(d, today, id, b) { Object.assign(find(d.tasks, id), taskFields(b, today)) },
  deleteTask(d, today, id) { d.tasks = d.tasks.filter(t => t.id !== id && t.parent_id !== id) },
  toggleTask(d, today, id, done) {
    const t = find(d.tasks, id)
    if (!!t.done_at === done) return
    if (done && t.repeat) {
      d.tasks.push({ ...t, id: d.nextId++, repeat: '', done_at: Date.now(), parent_id: t.id })
      t.due_date = nextDue(t.due_date, t.repeat, today, t.anchor)
    } else if (!done && t.parent_id) {
      // Ångra: ta bort den avklarade förekomsten och flytta tillbaka originalet
      const parent = d.tasks.find(x => x.id === t.parent_id)
      if (parent && t.due_date < parent.due_date) parent.due_date = t.due_date
      d.tasks = d.tasks.filter(x => x !== t)
    } else t.done_at = done ? Date.now() : null
  },
  addHabit(d, today, b) { 
    const h = habitFields(b, today)
    d.habits.push({ id: d.nextId++, ...h, archived: false, logs: h.kind === 'avoid' ? heldSince(h.start_date, today) : {} })
  },
  editHabit(d, today, id, b) { Object.assign(find(d.habits, id), habitFields(b, today)) },
  archiveHabit(d, today, id, archived) { find(d.habits, id).archived = archived },
  deleteHabit(d, today, id) { d.habits = d.habits.filter(h => h.id !== id) },
  log(d, today, id, date, value) {
    const h = find(d.habits, id), v = Number(value)
    if (!isDate(date) || date > today) throw new Error('Datumet är ogiltigt.')
    if (!(v >= 0 && v < 1e6)) throw new Error('Värdet är ogiltigt.')
    // Gym: en sparad nolla betyder "räkna inte det här passet" och vinner över hämtade pass
    if (v || (h.kind === 'gym' && workoutDays(d).has(date))) h.logs[date] = v
    else delete h.logs[date]
    if (!v && h.types) delete h.types[date]
  },
  /** Avstå: tom -> klarat (1) -> missat (0) -> tom. Läser det sparade värdet, så snabba dubbeltryck räknas rätt. */
  cycleAvoid(d, today, id, date) {
    const h = find(d.habits, id)
    if (h.kind !== 'avoid' || !isDate(date) || date > today) throw new Error('Datumet är ogiltigt.')
    if (h.logs[date] === undefined) h.logs[date] = 1
    else if (h.logs[date]) h.logs[date] = 0
    else delete h.logs[date]
  },
  /** Slår av eller på en träningstyp för en gymdag. */
  gymType(d, today, id, date, type) {
    const h = find(d.habits, id)
    if (h.kind !== 'gym' || !isDate(date) || date > today || !GYM_TYPES.includes(type)) throw new Error('Ogiltigt gympass.')
    const old = h.types?.[date] ?? []
    h.types = { ...h.types, [date]: GYM_TYPES.filter(t => old.includes(t) !== (t === type)) }
  },
}

/** Dagar med ett styrkepass, från openGym eller klockan. Promenader och löpning räknas inte. */
export const workoutDays = d => new Set([...d.workouts.opengym, ...d.workouts.google.filter(w => GYM.has(w.type))].map(w => w.date))

export function view(d, today) {
  const auto = workoutDays(d), autoLogs = Object.fromEntries([...auto].map(x => [x, 1]))
  const habits = d.habits.map(h => {
    const logs = h.kind === 'gym' ? { ...autoLogs, ...h.logs } : h.logs
    return { ...h, logs, ...habitStats(h, new Map(Object.entries(logs)), today) }
  }).sort((a, b) => a.archived - b.archived)
  const health = {}
  // openGym sist: en vägning där är inskriven för hand och får vinna
  for (const source of [d.health.google, d.health.opengym]) {
    for (const [metric, days] of Object.entries(source)) health[metric] = { ...health[metric], ...days }
  }
  for (const m of Object.keys(health)) health[m] = Object.fromEntries(Object.entries(health[m]).filter(([x]) => x <= today).sort(([a], [b]) => a.localeCompare(b)))
  const gym = habits.find(h => h.kind === 'gym' && !h.archived) ?? null
  const types = gym?.types ?? {}
  const gymDays = Object.entries(gym?.logs ?? autoLogs).filter(([x, v]) => v > 0 && x <= today).map(([x]) => x)
  // Dagar som bara är ibockade för hand visas också bland passen
  const manual = gymDays.filter(x => !auto.has(x)).map(date => ({ id: `dag-${date}`, source: 'manual', date, name: gym?.name ?? 'Gym', volume: 0, prs: [], entries: [], types: types[date] ?? [] }))
  const nameOf = id => (Object.hasOwn(d.names, id) ? d.names[id] : `Övning ${id}`)
  const mark = (list, source) => list.map(w => ({ ...w, source }))
  const key = t => `${t.due_date ?? '9999'} ${t.due_time ?? '99'}`
  return {
    today, habits, health, gym,
    gymDays, gymTypes: types,
    tasks: d.tasks.filter(t => !t.done_at || t.done_at > Date.now() - 7 * 864e5).sort((a, b) => key(a).localeCompare(key(b)) || a.id - b.id),
    workouts: [...manual, ...mergeWorkouts(mark(d.workouts.opengym, 'opengym'), mark(d.workouts.google, 'google'))
      .map(w => ({ ...w, prs: w.prs.map(nameOf), entries: w.entries.map(e => ({ name: nameOf(e.id), sets: e.sets })), types: w.source === 'opengym' || GYM.has(w.type) ? types[w.date] ?? [] : [] }))]
      .sort((a, b) => b.date.localeCompare(a.date) || (b.start ?? 0) - (a.start ?? 0)),
    exercises: exerciseSeries(d.workouts.opengym, nameOf),
    backupDue: diffDays(d.backupDay ?? today, today) >= 14, google: d.google, opengymAt: d.opengymAt,
  }
}
