// Ren logik utan databas eller nätverk: datum, upprepning, streaks och träningsstatistik.
// Alla datum är 'YYYY-MM-DD' i användarens tidszon.

const pad = n => String(n).padStart(2, '0')
export const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const timeOf = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const ms = s => Date.parse(s + 'T00:00:00Z')
export const addDays = (s, n) => new Date(ms(s) + n * 864e5).toISOString().slice(0, 10)
export const diffDays = (a, b) => Math.round((ms(b) - ms(a)) / 864e5)
const weekday = s => (new Date(ms(s)).getUTCDay() + 6) % 7 // måndag = 0
export const weekStart = s => addDays(s, -weekday(s))
export const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s
export const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)

function step(date, repeat, anchor) {
  if (repeat === 'daily') return addDays(date, 1)
  if (repeat === 'weekly') return addDays(date, 7)
  if (repeat === 'weekdays') {
    do date = addDays(date, 1); while (weekday(date) > 4)
    return date
  }
  // monthly: håll fast vid ursprungsdagen, så att den 31:a inte glider till den 28:e för gott
  const [y, m] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(anchor, last))).toISOString().slice(0, 10)
}

/** Nästa datum efter både uppgiftens datum och i dag. */
export function nextDue(due, repeat, today, anchor = Number(due.slice(8))) {
  let next = due
  do next = step(next, repeat, anchor); while (next <= today)
  return next
}

/** habit: {kind, target, per_week}; logs: Map(datum -> värde) */
export function habitStats(habit, logs, today) {
  const done = [...logs].filter(([d, v]) => v >= habit.target && d <= today).map(([d]) => d).sort()
  const days = new Set(done)
  const monday = weekStart(today)
  const thisWeek = done.filter(d => d >= monday).length
  const all = runs(days, today, 1)
  // En dag som markerats som missad bryter sviten direkt, även i dag
  if (habit.kind === 'avoid' && logs.get(today) === 0) Object.assign(all, { streak: 0, lost: runs(days, addDays(today, -1), 1).streak })
  if (habit.per_week >= 7) return { ...all, streakUnit: 'dagar', thisWeek }
  const perWeek = new Map()
  for (const d of done) perWeek.set(weekStart(d), (perWeek.get(weekStart(d)) ?? 0) + 1)
  const weeks = new Set([...perWeek].filter(([, n]) => n >= habit.per_week).map(([w]) => w))
  return { ...runs(weeks, monday, 7), streakUnit: 'veckor', thisWeek }
}

/** Vad som händer med sviten om date markeras som missad: {before, after} i dagar. */
export function missCost(habit, today, date) {
  const logs = new Map(Object.entries(habit.logs)), stats = () => habitStats(habit, logs, today).streak
  // Dagen i dag är inte slut, så den räknas inte som en redan vunnen dag
  if (date === today) logs.delete(date)
  const before = stats()
  logs.set(date, 0)
  return { before, after: stats() }
}
/** Dagliga vanor: före midnatt. Veckovanor: när varje dag som är kvar av veckan behövs. */
export function atRisk(habit, today, hour) {
  if (!habit.streak || habit.logs[today] >= habit.target) return false
  if (habit.per_week >= 7) return hour >= 18 && habit.logs[today] !== 0
  const need = habit.per_week - habit.thisWeek
  return need > 0 && need === 7 - diffDays(weekStart(today), today)
}

const MILESTONES = [7, 30, 100, 200, 365]
/** {last, next}: senast nådda och nästa milstolpe. Efter ett år är det varje år. */
export function milestone(days) {
  const year = Math.floor(days / 365) * 365
  return {
    last: Math.max(year, ...MILESTONES.filter(m => m <= days), 0),
    next: MILESTONES.find(m => m > days) ?? year + 365,
  }
}

// Pågående period räknas när den är klar, men bryter aldrig sviten innan den är slut.
function runs(set, current, size) {
  let streak = 0
  for (let d = set.has(current) ? current : addDays(current, -size); set.has(d); d = addDays(d, -size)) streak++
  let best = 0, run = 0, prev = null
  for (const d of [...set].sort()) {
    run = prev && addDays(prev, size) === d ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  // lost: sviten som senast bröts, så länge ingen ny har börjat
  return { streak, best, lost: streak ? 0 : run }
}

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
const LB = 0.45359237
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d

/** openGyms lagrade pass -> vårt format. Allt i kg, bara avklarade arbetsset. */
export function normalizeWorkout(w, unit) {
  if (!w || typeof w !== 'object' || w.id == null || !Array.isArray(w.entries)) return null
  const start = num(w.start) || null, end = num(w.end) || null
  const date = isDate(w.d) ? w.d : start ? dayOf(new Date(start)) : null
  if (!date) return null
  const k = unit === 'lb' ? LB : 1
  let volume = 0, setCount = 0
  const entries = []
  for (const e of w.entries) {
    if (e?.id == null) continue
    const sets = []
    for (const s of Array.isArray(e.sets) ? e.sets : []) {
      if (!s || (s.phase ? s.phase === 'warmup' : s.warmup === true)) continue
      const rows = s.sides?.L && s.sides?.R ? [s.sides.L, s.sides.R] : [s]
      for (const r of rows) {
        if (!r.done) continue
        setCount++
        volume += num(r.w) * num(r.r)
        if (r.type === 'dropset') for (const d of Array.isArray(r.drops) ? r.drops : []) volume += num(d?.w) * num(d?.r)
        sets.push({
          w: round(num(r.w) * k), r: num(r.r),
          ...(num(s.sec) ? { sec: num(s.sec) } : {}), ...(num(s.min) ? { min: num(s.min) } : {}),
        })
      }
    }
    if (sets.length) entries.push({ id: String(e.id), sets })
  }
  // openGyms eget tal tar hänsyn till saker som hantelpar; använd det när det finns.
  const total = Number.isFinite(w.vol) && w.vol > 0 ? w.vol : volume
  return {
    id: String(w.id), date, name: String(w.name || 'Träningspass').slice(0, 200), start, end,
    volume: Math.round(total * k), sets: setCount,
    prs: Array.isArray(w.prs) ? w.prs.map(String) : [], entries,
  }
}

/** Utveckling per övning: uppskattat 1RM (Epley) eller flest reps för kroppsviktsövningar. */
export function exerciseSeries(workouts, nameOf) {
  const by = new Map()
  for (const w of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const e of w.entries) {
      const x = by.get(e.id) ?? by.set(e.id, { rm: new Map(), reps: new Map(), days: new Set() }).get(e.id)
      x.days.add(w.date)
      for (const s of e.sets) {
        if (s.r > 0) x.reps.set(w.date, Math.max(x.reps.get(w.date) ?? 0, s.r))
        // Formeln blir opålitlig vid många reps
        if (s.w > 0 && s.r > 0 && s.r <= 12) {
          x.rm.set(w.date, Math.max(x.rm.get(w.date) ?? 0, s.r === 1 ? s.w : round(s.w * (1 + s.r / 30))))
        }
      }
    }
  }
  return [...by].map(([id, x]) => {
    const weighted = x.rm.size > 0
    return {
      id, name: nameOf(id), metric: weighted ? '1rm' : 'reps', sessions: x.days.size,
      points: [...(weighted ? x.rm : x.reps)].map(([date, value]) => ({ date, value })),
    }
  }).filter(x => x.points.length).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name))
}

/** Ett styrkepass kan finnas både i openGym och på klockan. Slå ihop dem i stället för att räkna dubbelt. */
export function mergeWorkouts(gym, watch) {
  const out = gym.map(w => ({ ...w }))
  for (const g of watch) {
    const twin = out.find(w => w.source === 'opengym' && w.start && w.end && g.start && g.end &&
      Math.min(w.end, g.end) - Math.max(w.start, g.start) > 0.5 * Math.min(w.end - w.start, g.end - g.start))
    if (twin) { twin.hr ??= g.hr; twin.kcal ??= g.kcal } else out.push(g)
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || (b.start ?? 0) - (a.start ?? 0))
}
