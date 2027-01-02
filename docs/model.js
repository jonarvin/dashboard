// All data är ett enda dokument. Här finns reglerna för hur det ändras och visas, utan webbläsarberoenden.
import { addDays, diffDays, habitStats, isDate, isTime, nextDue } from './logic.js'

const REPEATS = ['', 'daily', 'weekdays', 'weekly', 'monthly']
// Klockan loggar promenader och andning av sig själv. De räknas inte som träning.
const NOT_TRAINING = /WALK|MEDITAT|BREATH|MINDFUL/

export const VERSION = 4
// Ett streck är {c: färg, w: bredd, p: [x, y, x, y, ...]} där pappret alltid är 1000 brett
export const PENS = ['ink', 'red', 'blue', 'green']
export const TYPES = ['Styrka', 'Kondition', 'Sport', 'Rörlighet']

const habit = (id, name, kind, today, rest) => ({ id, name, kind, target: 1, unit: '', per_week: 7, start_date: today, archived: false, logs: {}, ...rest })
const meditation = (id, today) => habit(id, 'Meditation', 'do', today, { target: 10, unit: 'min' })
const sleep = (id, today) => habit(id, 'Sömn', 'sleep', today, { target: 7 })

// Träningsvanan heter 'gym' i datan av historiska skäl
export const empty = today => ({
  v: VERSION, nextId: 5, tasks: [], backupDay: today, // senaste kopian, eller första dagen
  habits: [habit(1, 'Träning', 'gym', today, { per_week: 3 }), habit(2, 'Läsa', 'do', today), meditation(3, today), sleep(4, today)],
  health: { google: {} }, workouts: { google: [] }, notes: [],
  google: { clientId: '', at: null, error: null, synced: null },
})

/** Fyller i alla dagar från och med start till och med i går. */
const heldSince = (start, today) => {
  const logs = {}
  for (let d = start; d < today; d = addDays(d, 1)) logs[d] = 1
  return logs
}
export function migrate(d, today) {
  if (d.v === 1) {
    // v1 sparade återfall för "avstå"-vanor. Nu sparas dagarna man klarat.
    for (const h of d.habits) {
      if (h.kind !== 'avoid') continue
      const slips = h.logs
      h.logs = Object.fromEntries(Object.entries(heldSince(h.start_date, today)).filter(([day]) => !slips[day]))
      h.per_week = 7
    }
    d.v = 2
  }
  if (d.v === 2) {
    // v3: openGym är borta. Importerade pass blir vanliga bockar, och gym blir träning.
    for (const h of d.habits) {
      if (h.kind !== 'gym') continue
      if (h.name === 'Gym') h.name = 'Träning'
      for (const w of d.workouts.opengym) if (w.date <= today) h.logs[w.date] ??= 1
      for (const [day, list] of Object.entries(h.types ?? {})) {
        const now = list.map(t => (t === 'Ben' || t === 'Överkropp' ? 'Styrka' : t))
        h.types[day] = TYPES.filter(t => now.includes(t))
      }
    }
    if (d.health.opengym.weight) d.health.google.weight = { ...d.health.google.weight, ...d.health.opengym.weight }
    if (!d.habits.some(h => /medit/i.test(h.name))) d.habits.push(meditation(d.nextId++, today))
    d.habits.push(sleep(d.nextId++, today))
    d.health = { google: d.health.google }
    d.workouts = { google: d.workouts.google }
    delete d.names
    delete d.opengymAt
    d.v = 3
  }
  if (d.v === 3) { d.notes = []; d.v = 4 }
  return d
}

export function parseBackup(text, today) {
  let d
  try { d = JSON.parse(text) } catch { throw new Error('Filen är inte en säkerhetskopia.') }
  const ok = [1, 2, 3, 4].includes(d?.v) && Number.isInteger(d.nextId) && Array.isArray(d.tasks) && Array.isArray(d.habits) &&
    d.habits.every(h => h.logs) && d.health?.google && Array.isArray(d.workouts?.google) && d.google &&
    (d.v < 4 || (Array.isArray(d.notes) && d.notes.every(n => typeof n?.text === 'string' && Number.isFinite(n.created) &&
      (n.strokes ?? []).every(s => PENS.includes(s?.c) && Number.isFinite(s.w) && Array.isArray(s.p) && s.p.length > 1 && s.p.every(Number.isFinite))))) &&
    (d.v >= 3 || (d.health.opengym && Array.isArray(d.workouts.opengym)))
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
  if (!['do', 'avoid', 'gym', 'sleep'].includes(b.kind)) throw new Error('Typen är ogiltig.')
  const target = b.kind === 'do' ? Number(b.target ?? 1) : b.kind === 'sleep' ? Number(b.target ?? 7) : 1, perWeek = b.kind === 'avoid' ? 7 : Number(b.per_week ?? 7)
  if (!(target > 0 && target < 1e6)) throw new Error('Målet ska vara större än noll.')
  if (b.kind === 'sleep' && target > 16) throw new Error('Sömnmålet kan vara högst 16 timmar.')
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
    // Träning: en sparad nolla betyder "räkna inte det här passet" och vinner över hämtade pass
    if (v || (h.kind === 'gym' && workoutDays(d).has(date))) h.logs[date] = v
    else delete h.logs[date]
    if (!v && h.types) delete h.types[date]
  },
  /** Natten hör till dagen man vaknar. null tar bort den, och klockans värde gäller om det finns. */
  setSleep(d, today, id, date, minutes) {
    const h = find(d.habits, id)
    if (h.kind !== 'sleep' || !isDate(date) || date > today) throw new Error('Datumet är ogiltigt.')
    if (minutes === null) { delete h.logs[date]; return }
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('Sömntiden ska vara mellan 1 minut och 24 timmar.')
    h.logs[date] = Math.round(minutes / 60 * 100) / 100
  },
  /** Avstå: 1 klarat, 0 missat, null tomt. */
  markAvoid(d, today, id, date, value) {
    const h = find(d.habits, id)
    if (h.kind !== 'avoid' || !isDate(date) || date > today || ![1, 0, null].includes(value)) throw new Error('Datumet är ogiltigt.')
    if (value === null) delete h.logs[date]
    else h.logs[date] = value
  },
  /** En sida i blocket. id väljs av sidan, så att snabba sparningar alltid träffar samma. En tom sida finns inte. */
  saveNote(d, today, { id, text, created, strokes = [] }) {
    const old = d.notes.find(n => n.id === id)
    if (!text.trim() && !strokes.length) d.notes = d.notes.filter(n => n !== old)
    else if (old) Object.assign(old, { text, strokes })
    else d.notes.push({ id, text, created, strokes })
  },
  /** Slår av eller på en träningstyp för en gymdag. */
  gymType(d, today, id, date, type) {
    const h = find(d.habits, id)
    if (h.kind !== 'gym' || !isDate(date) || date > today || !TYPES.includes(type)) throw new Error('Ogiltigt pass.')
    const old = h.types?.[date] ?? []
    h.types = { ...h.types, [date]: TYPES.filter(t => old.includes(t) !== (t === type)) }
  },
}

const isTraining = w => !NOT_TRAINING.test(w.type)
/** Dagar med ett träningspass från klockan. */
export const workoutDays = d => new Set(d.workouts.google.filter(isTraining).map(w => w.date))

export function view(d, today) {
  const auto = workoutDays(d), autoLogs = Object.fromEntries([...auto].map(x => [x, 1]))
  const nights = Object.fromEntries(Object.entries(d.health.google.sleep ?? {}).filter(([, m]) => m > 0).map(([x, m]) => [x, Math.round(m / 60 * 100) / 100]))
  const habits = d.habits.map((h, i) => {
    // Det man själv fyllt i vinner över klockan
    const logs = h.kind === 'gym' ? { ...autoLogs, ...h.logs } : h.kind === 'sleep' ? { ...nights, ...h.logs } : h.logs
    return { ...h, color: `c${i % 6}`, logs, ...habitStats(h, new Map(Object.entries(logs)), today), ...(h.kind === 'sleep' ? { own: h.logs } : {}) }
  }).sort((a, b) => a.archived - b.archived)
  const slept = habits.find(h => h.kind === 'sleep' && !h.archived)
  const health = { ...d.health.google }
  if (slept) health.sleep = Object.fromEntries(Object.entries(slept.logs).map(([x, v]) => [x, Math.round(v * 60)]))
  for (const m of Object.keys(health)) health[m] = Object.fromEntries(Object.entries(health[m]).filter(([x]) => x <= today).sort(([a], [b]) => a.localeCompare(b)))
  const gym = habits.find(h => h.kind === 'gym' && !h.archived) ?? null
  const types = gym?.types ?? {}
  const gymDays = Object.entries(gym?.logs ?? autoLogs).filter(([x, v]) => v > 0 && x <= today).map(([x]) => x)
  // Dagar som bara är ibockade för hand visas också bland passen
  const manual = gymDays.filter(x => !auto.has(x)).map(date => ({ id: `dag-${date}`, date, name: gym?.name ?? 'Träning', types: types[date] ?? [] }))
  const key = t => `${t.due_date ?? '9999'} ${t.due_time ?? '99'}`
  return {
    today, habits, health, gym, gymDays, gymTypes: types,
    tasks: d.tasks.filter(t => !t.done_at || t.done_at > Date.now() - 7 * 864e5).sort((a, b) => key(a).localeCompare(key(b)) || a.id - b.id),
    workouts: [...manual, ...d.workouts.google.map(w => ({ ...w, types: isTraining(w) ? types[w.date] ?? [] : [] }))]
      .sort((a, b) => b.date.localeCompare(a.date) || (b.start ?? 0) - (a.start ?? 0)),
    notes: [...d.notes].sort((a, b) => b.created - a.created),
    backupDue: diffDays(d.backupDay ?? today, today) >= 14, google: d.google,
  }
}
