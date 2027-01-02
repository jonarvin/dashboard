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
  // En för kort natt är redan avgjord och går inte att rädda
  if (habit.per_week >= 7) return hour >= 18 && (habit.kind === 'sleep' ? habit.logs[today] === undefined : habit.logs[today] !== 0)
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

/** Streck [x, y, x, y, ...] till en mjuk linje genom mittpunkterna. */
export function strokePath(p) {
  let d = `M${p[0]} ${p[1]}`
  for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`
  return d + (p.length > 2 ? `L${p.at(-2)} ${p.at(-1)}` : 'h.1')
}
/** Rör en cirkel vid (x, y) strecket? */
export function strokeHit({ p, w }, x, y, r) {
  for (let i = 0; i < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], dx = (p[i + 2] ?? ax) - ax, dy = (p[i + 3] ?? ay) - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= r + w / 2) return true
  }
  return false
}

/** Var i en andningsövning man är efter ms. steps: [[text, sekunder, slutnivå]], nivån går mellan 0 och 1. */
export function breath(steps, rounds, ms) {
  const round = steps.reduce((n, [, s]) => n + s * 1000, 0)
  if (ms >= round * rounds) return { done: true }
  let at = ms % round, from = steps.at(-1)[2]
  for (const [text, s, to] of steps) {
    if (at < s * 1000) {
      const p = at / (s * 1000)
      return { done: false, text, left: Math.ceil(s - at / 1000), level: from + (to - from) * (1 - Math.cos(Math.PI * p)) / 2, rounds: rounds - Math.floor(ms / round) }
    }
    at -= s * 1000
    from = to
  }
}
