import { chart, h, s as svgEl } from './chart.js'
import { buzz, burst, flip, flood, holdButton, pop, shatter, sweep, tear } from './fx.js'
import { atRisk, dayOf, milestone, missCost, strokeHit, strokePath } from './logic.js'
import { actions, parseBackup, TYPES, view } from './model.js'
import { currentToken, fetchGoogle, finishLogin, forgetToken, redirectUri, startLogin } from './google.js'
import { quoteFor } from './citat.js'
import { read, today, update } from './store.js'

const $ = id => document.getElementById(id)
let S = null, page = null, toastTimer, back = 0, shown = 'gym', gymDate = null // back: hur många veckor bakåt dagraderna visar

// ---------- hjälpare ----------
const parse = d => new Date(d + 'T12:00:00')
const day = (d, o) => parse(d).toLocaleDateString('sv-SE', o)
const add = (d, n) => { const x = parse(d); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
const monday = d => add(d, -((parse(d).getDay() + 6) % 7))
const short = d => day(d, { day: 'numeric', month: 'short' }).replace('.', '')
const long = d => day(d, { weekday: 'long', day: 'numeric', month: 'long' })
const nf = (v, max = 1) => v.toLocaleString('sv-SE', { maximumFractionDigits: max })
const hm = m => { const n = Math.round(m); return n < 60 ? `${n} min` : n % 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n / 60} h` }
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

function toast(message, action) { // action: {label, run}
  const [span, button] = $('toast').children
  span.textContent = message
  button.hidden = !action
  button.textContent = action?.label ?? ''
  button.onclick = () => { $('toast').hidden = true; action.run() }
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { $('toast').hidden = true }, action ? 20_000 : 5000)
}
/** Kör en ändring ur model.js och ritar om. Fel visas där de hör hemma. */
async function act(name, ...args) {
  const error = args.at(-1) instanceof Element ? args.pop() : null
  if (error) error.textContent = ''
  try {
    await update(doc => { actions[name](doc, today(), ...args) })
    await load()
    return true
  } catch (e) {
    if (error) error.textContent = e.message; else { toast(e.message); if (S) render() }
    return false
  }
}
async function load() {
  S = view(await read(), today())
  render()
}
function render() {
  const key = document.activeElement?.dataset?.k
  renderHeader(); renderTasks(); renderHabits(); renderTraining(); renderQuote(); renderNotes(); renderSettings()
  if (key) document.querySelector(`[data-k="${key}"]`)?.focus({ preventScroll: true })
}

// ---------- översikt ----------
function renderHeader() {
  $('date').textContent = long(S.today)
  const fig = (label, value, note) => h('div', { class: 'fig' }, h('b', {}, value), h('small', {}, label), note)
  const H = S.health
  const latest = m => Object.keys(H[m] ?? {}).at(-1)
  const out = []
  const sleep = H.sleep?.[S.today], rhr = latest('rhr'), steps = H.steps?.[S.today]
  if (H.steps) out.push(fig('steg i dag', steps == null ? '–' : nf(steps)))
  if (sleep != null || H.steps) out.push(fig('sömn i natt', sleep == null ? '–' : hm(sleep).replace(' min', '')))
  if (rhr) out.push(fig(rhr !== S.today ? `vilopuls ${short(rhr)}` : 'vilopuls', `${H.rhr[rhr]}`))
  if (!out.length) out.push(h('p', { class: 'cta' }, 'Steg, sömn och vilopuls visas här när du har ', h('a', { href: '#installningar' }, 'anslutit Google Health'), '.'))
  if (S.gym) {
    const { thisWeek: n, per_week: goal } = S.gym
    out.push(fig('pass i veckan', `${n} av ${goal}`,
      h('div', { class: 'week', 'aria-hidden': 'true' }, Array.from({ length: goal }, (_, i) => h('i', { class: i < n && 'on' })))))
  }
  $('figures').replaceChildren(...out)
  const due = dueToday(), done = due.filter(isDone).length
  $('goal').hidden = !due.length
  $('goal').classList.toggle('all', done === due.length)
  $('goal').replaceChildren(h('div', { class: 'bars', 'aria-hidden': 'true' }, due.map(x => h('i', { class: `${x.color} ${isDone(x) ? 'on' : ''}` }))),
    h('b', {}, done === due.length ? 'Alla dagens vanor klara!' : `${done} av ${due.length} vanor klara i dag`))
}

const REPEAT = { daily: 'varje dag', weekdays: 'vardagar', weekly: 'varje vecka', monthly: 'varje månad' }
function renderTasks() {
  const t = S.today, open = S.tasks.filter(x => !x.done_at)
  const clock = new Date().toTimeString().slice(0, 5)
  const late = x => x.due_date && (x.due_date < t || (x.due_date === t && x.due_time && x.due_time <= clock))
  const groups = [
    ['Försenat', open.filter(late)], ['I dag', open.filter(x => x.due_date === t && !late(x))],
    ['Kommande', open.filter(x => x.due_date > t)], ['Utan datum', open.filter(x => !x.due_date)],
  ]
  const row = x => {
    const when = x.due_date && (x.due_date === t ? '' : x.due_date === add(t, 1) ? 'i morgon' : day(x.due_date, { weekday: 'short', day: 'numeric', month: 'short' }))
    const meta = [[when, x.due_time].filter(Boolean).join(' '), REPEAT[x.repeat], x.notes].filter(Boolean).join(' · ')
    return h('div', { class: x.done_at ? 'task done' : 'task' },
      h('button', { class: 'check', role: 'checkbox', 'aria-checked': x.done_at ? 'true' : 'false', 'aria-label': x.title, 'data-k': `t${x.id}`, onclick: async e => { const spot = h('i'), b = e.currentTarget.getBoundingClientRect(); spot.getBoundingClientRect = () => b; if (await act('toggleTask', x.id, !x.done_at) && !x.done_at) { buzz(25); burst(spot, ['c0', 'c1', 'c2', 'c3'], 12, 70) } } }),
      h('button', { class: 'open', disabled: !!x.done_at, onclick: () => openTask(x) }, x.title, meta && h('small', {}, meta)))
  }
  const done = S.tasks.filter(x => x.done_at).sort((a, b) => b.done_at - a.done_at)
  $('tasks').replaceChildren(
    ...(open.length ? [] : [h('p', { class: 'empty' }, 'Inget att göra just nu.')]),
    ...groups.filter(([, l]) => l.length).flatMap(([name, l]) => [h('h3', { class: name === 'Försenat' && 'late' }, name), ...l.map(row)]),
    ...(done.length ? [h('details', { id: 'done', open: $('done')?.open }, h('summary', {}, `Klart senaste veckan (${done.length})`), done.map(row))] : []))
}

// ---------- vanor ----------
const cell = (x, d) => (x.kind === 'avoid' && x.logs[d] === 0 ? 'miss' : !x.logs[d] ? '' : x.logs[d] >= x.target ? 'on' : 'part')
const CELL = { on: 'klart', part: 'påbörjat', '': 'inte gjort' }
const AVOID = { on: 'klarade det', miss: 'missade', '': 'inte ibockat' }
const SLEEP = { on: 'nådde målet', part: 'under målet', '': 'inte ifyllt' }
const say = (x, c) => ({ avoid: AVOID, sleep: SLEEP }[x.kind] ?? CELL)[c]
const isDone = x => cell(x, S.today) === 'on'
/** Dagens mål: dagliga vanor, plus veckovanor som gjorts i dag. Vilodagar ska inte kosta något. */
const dueToday = () => S.habits.filter(x => !x.archived && (x.per_week >= 7 || isDone(x)))
const isDaily = x => x.streakUnit === 'dagar'
const unit = (x, n) => (isDaily(x) ? plural(n, 'dag', 'dagar') : plural(n, 'vecka', 'veckor'))
const fresh = x => S.habits.find(y => y.id === x.id)

async function log(x, date, value) {
  if (x.kind === 'gym') gymDate = value ? date : null
  const allBefore = dueToday().every(isDone)
  if (await act('log', x.id, date, value)) celebrate(x, date, allBefore)
}
/** x är vanan före ändringen. Firar bara när en dag just blivit klar. */
function celebrate(x, date, allBefore) {
  const now = fresh(x)
  if (cell(now, date) !== 'on' || cell(x, date) === 'on') return
  const key = k => document.querySelector(`#habits-today [data-k="${k}"]`)
  const button = key(`h${x.id}`), card = button?.closest('.habit')
  pop(key(`h${x.id}-${date}`)?.lastChild)
  if (now.streak > x.streak) pop(card?.querySelector('.count b'))
  buzz(25)
  const { last } = milestone(now.streak)
  if (isDaily(now) && last > milestone(x.streak).last) return win(now, last)
  if (date !== S.today) return burst(key(`h${x.id}-${date}`), [x.color], 8, 50)
  flood(card, button)
  burst(button, [x.color, 'ink'], 20)
  if (!allBefore && dueToday().length > 1 && dueToday().every(isDone)) {
    buzz([40, 60, 40, 60, 90])
    pop($('goal').querySelector('b'))
    setTimeout(() => burst($('goal'), dueToday().map(y => y.color), 60, 240), 350)
  } else if (!isDaily(now) && now.thisWeek === now.per_week) toast(`Veckans mål klart: ${now.per_week} av ${now.per_week}.`)
}
function win(x, days) {
  $('win-dialog').className = x.color
  $('win-count').textContent = days
  $('win-text').textContent = `dagar i rad: ${x.name}`
  $('win-next').textContent = `Nästa mål är ${milestone(days).next} dagar.`
  $('win-dialog').showModal()
  buzz([60, 60, 60, 60, 200])
  pop($('win-count'))
  const colors = ['ink', 'paper', 'c0', 'c2', 'c4']
  burst($('win-count'), colors, 60, 260)
  setTimeout(() => { if ($('win-dialog').open) burst($('win-count'), colors, 40, 190) }, 450)
}

// Ett tryck i taget, så att ett snabbt dubbeltryck ser det första tryckets resultat
let queue = Promise.resolve()
const tapAvoid = (x, date) => { queue = queue.then(() => avoid(x.id, date)).catch(e => toast(e.message)) }
async function avoid(id, date) {
  const x = S.habits.find(y => y.id === id), c = x && cell(x, date)
  if (!x || document.querySelector('dialog[open]')) return
  if (c === 'on') return openMiss(x, date)
  const allBefore = dueToday().every(isDone)
  if (!await act('markAvoid', id, date, c === 'miss' ? null : 1)) return
  if (c === 'miss') toast('Markeringen är borttagen.'); else celebrate(x, date, allBefore)
}
let miss = null
function openMiss(x, date) {
  sweep()
  const { before, after } = missCost(x, S.today, date)
  miss = { x, date, before, after }
  const d = $('miss-dialog')
  d.className = x.color
  $('miss-count').textContent = before
  $('miss-heading').textContent = before > after ? `Bryta ${unit(x, before)} i rad?` : 'Markera som missad?'
  $('miss-text').textContent = before <= after ? `${x.name}, ${long(date)}. Din nuvarande svit påverkas inte.`
    : after ? `${x.name}: missade du ${long(date)} blir bara ${unit(x, after)} kvar.`
      : `${x.name}: du har hållit sedan ${long(add(S.today, -before))}. Allt det börjar om från noll.`
  $('miss-hint').textContent = 'Knappen måste hållas in hela vägen.'
  $('miss-ask').hidden = false
  $('miss-after').hidden = true
  d.showModal()
  $('miss-keep').focus()
}
async function breakStreak() {
  const { x, date, before, after } = miss
  if (!await act('markAvoid', x.id, date, 0)) return $('miss-dialog').close()
  $('miss-ask').hidden = true
  $('miss-dialog').classList.add('broken')
  if (before > after) await shatter($('miss-count'))
  $('miss-count').textContent = fresh(x).streak
  $('miss-heading').textContent = before > after ? `${unit(x, before - after)} borta` : 'Markerad som missad'
  $('miss-text').textContent = before > after ? `Ditt rekord är ${unit(x, fresh(x).best)}. Det tar lika lång tid att komma dit igen.` : ''
  $('miss-after').hidden = false
  $('miss-close').focus()
}
let night = null
function openNight(x, date) {
  // Förifyll med natten själv, annars den senaste, för de flesta nätter liknar varandra
  const last = x.logs[date] ?? Object.entries(x.logs).sort(([a], [b]) => b.localeCompare(a))[0]?.[1] ?? x.target
  const min = Math.round(last * 60)
  night = { x, date }
  $('sleep-heading').textContent = date === S.today ? 'Hur länge sov du i natt?' : `Natten till ${long(date)}`
  $('sleep-h').value = Math.floor(min / 60)
  $('sleep-m').value = min % 60
  $('sleep-clear').hidden = !x.own[date]
  $('sleep-form').querySelector('.error').textContent = ''
  nightSum()
  $('sleep-dialog').showModal()
  $('sleep-h').select()
}
const typedSleep = () => Number($('sleep-h').value) * 60 + Number($('sleep-m').value)
function nightSum() {
  const gap = typedSleep() - Math.round(night.x.target * 60)
  $('sleep-sum').textContent = gap >= 0 ? `Målet på ${hm(night.x.target * 60)} är klart` : `${hm(-gap)} under målet`
}
/** Hur långt det är till nästa mål: milstolpen, eller veckans pass. */
function goalRow(x) {
  if (!isDaily(x)) {
    return h('div', { class: 'mile' }, h('progress', { max: x.per_week, value: Math.min(x.thisWeek, x.per_week), 'aria-label': 'Veckans mål' }),
      h('span', { class: 'muted' }, `${x.thisWeek} av ${x.per_week} den här veckan`))
  }
  const { last, next } = milestone(x.streak)
  return h('div', { class: 'mile' }, h('progress', { max: next - last, value: x.streak - last, 'aria-label': `Mot ${next} dagar` }),
    h('span', { class: 'muted' }, `${plural(next - x.streak, 'dag', 'dagar')} kvar till ${next}`))
}
/** Träning: vad som tränades, för dagen som senast bockades i. */
function gymRow(x) {
  const d = gymDate && x.logs[gymDate] ? gymDate : x.logs[S.today] ? S.today : null
  if (!d) return
  const chosen = x.types?.[d] ?? []
  return h('div', { class: 'types', role: 'group', 'aria-label': `Vad tränade du ${long(d)}?` },
    h('span', { class: 'muted' }, d === S.today ? 'Vad tränade du i dag?' : `Vad tränade du ${day(d, { weekday: 'short', day: 'numeric', month: 'short' })}?`),
    h('div', {}, TYPES.map(t => h('button', { 'aria-pressed': String(chosen.includes(t)), 'data-k': `g${x.id}-${t}`, onclick: () => act('gymType', x.id, d, t) }, t))))
}
function streakText(x) {
  const goal = isDaily(x) ? '' : `${x.thisWeek} av ${x.per_week} den här veckan`
  const run = x.streak ? `${unit(x, x.streak)} i rad${x.best > x.streak ? `, längst ${x.best}` : ''}` : x.best ? `Längst ${unit(x, x.best)}` : ''
  return [goal, run].filter(Boolean).join(' · ') || 'Börja i dag'
}
const isLost = x => x.lost > 1 && !isDone(x)
function status(x) {
  if (isLost(x)) return `Du tappade ${unit(x, x.lost)}. Börja om.`
  if (atRisk(x, S.today, new Date().getHours())) return isDaily(x) ? `Bocka i före midnatt, annars bryts ${unit(x, x.streak)}` : `Du behöver varje dag som är kvar för att rädda ${unit(x, x.streak)}`
  const left = isDaily(x) ? 0 : x.per_week - x.thisWeek
  if (left > 0 && x.thisWeek) return `${left} till så är veckan klar`
  if (x.kind === 'sleep' && cell(x, S.today) === 'part') return `Under målet på ${hm(x.target * 60)} i natt`
  if (x.streak && x.streak >= x.best) return x.streak > 1 ? 'Din längsta svit hittills' : 'Bra start'
  return x.best ? `Rekord: ${unit(x, x.best)}` : 'Börja i dag'
}
function habitRow(x) {
  const t = S.today, c = cell(x, t), amount = x.kind === 'do' && (x.target !== 1 || x.unit)
  const risk = atRisk(x, t, new Date().getHours())
  const check = x.kind === 'avoid'
    ? h('button', { class: `check ${c}`, 'aria-label': `${x.name} i dag: ${say(x, c)}. Tryck en gång för klarat, en gång till om du missade.`, 'data-k': `h${x.id}`, onclick: () => tapAvoid(x, t) })
    : x.kind === 'sleep' ? h('button', { class: `check ${c === 'on' ? 'on' : ''}`, 'aria-label': `${x.name} i natt: ${say(x, c)}. Fyll i sömntid.`, 'data-k': `h${x.id}`, onclick: () => openNight(x, t) })
    : h('button', { class: 'check', role: 'checkbox', 'aria-checked': c === 'on' ? 'true' : 'false', 'aria-label': `${x.name} i dag`, 'data-k': `h${x.id}`, onclick: () => log(x, t, c === 'on' ? 0 : x.target) })
  return h('div', { class: `habit ${x.color} ${c === 'on' ? 'done' : isLost(x) ? 'lost' : risk ? 'risk' : ''}` },
    h('div', { class: 'htop' },
      h('div', { class: 'count' }, h('b', {}, String(x.streak)), h('small', {}, isDaily(x) ? (x.streak === 1 ? 'dag' : 'dagar') : x.streak === 1 ? 'vecka' : 'veckor')),
      h('div', {}, h('div', { class: 'name' }, x.name), h('div', { class: 'muted' }, status(x))), check),
    amount && h('label', { class: 'amount' }, h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: x.logs[t] || null, placeholder: '0', 'aria-label': `${x.name}: ${x.unit || 'antal'} i dag`, 'data-k': `a${x.id}`,
      onchange: e => log(x, t, Number(e.target.value) || 0) }), `av ${nf(x.target)} ${x.unit} i dag`),
    x.kind === 'sleep' && x.logs[t] && h('p', { class: 'night' }, `Sov ${hm(x.logs[t] * 60)}${x.own[t] ? '' : ' enligt Fitbit'}`),
    h('div', { class: 'days' }, Array.from({ length: 7 }, (_, i) => {
      const d = add(t, i - 6 - back * 7), c = cell(x, d)
      return h('button', { class: c, 'data-k': `h${x.id}-${d}`, 'aria-label': `${x.name} ${long(d)}: ${say(x, c)}. Tryck för att ändra.`,
        onclick: () => (x.kind === 'avoid' ? tapAvoid(x, d) : x.kind === 'sleep' ? openNight(x, d) : log(x, d, c === 'on' ? 0 : x.target)) },
      day(d, { weekday: 'short' }).slice(0, 2), h('span', {}, x.kind === 'sleep' && c ? nf(x.logs[d]) : c === 'on' ? '✓' : c === 'miss' ? '✕' : String(parse(d).getDate())))
    })), goalRow(x), x.kind === 'gym' && gymRow(x))
}
function renderHabits() {
  const active = S.habits.filter(x => !x.archived)
  $('week-label').textContent = back ? `${short(add(S.today, -6 - back * 7))} – ${short(add(S.today, -back * 7))}` : 'Senaste veckan'
  $('week-next').disabled = !back
  const none = () => h('div', { class: 'empty' }, h('p', {}, 'Lägg till något du vill göra, som att läsa 20 minuter, eller något du vill avstå från.'),
    h('div', { class: 'buttons' }, h('button', { class: 'primary', onclick: () => openHabit() }, 'Lägg till en vana')))
  $('habits-today').replaceChildren(...(active.length ? active.map(habitRow) : [none()]))
  const first = add(monday(S.today), -15 * 7)
  $('habits-all').replaceChildren(...(S.habits.length ? S.habits.map(x => {
    const days = Array.from({ length: 16 * 7 }, (_, i) => add(first, i)).filter(d => d <= S.today)
    const counted = days.map(d => cell(x, d))
    const hits = counted.filter(c => c === 'on').length
    const sum = `${plural(hits, 'dag', 'dagar')} klara`
    return h('div', { class: `habit ${x.color}` },
      h('div', { class: 'htop' }, h('div', {}, h('div', { class: 'name' }, x.name + (x.archived ? ' (arkiverad)' : '')), h('div', { class: 'muted' }, streakText(x))),
        h('button', { onclick: () => openHabit(x), 'aria-label': `Ändra ${x.name}` }, 'Ändra')),
      h('div', { class: 'grid12', role: 'img', 'aria-label': `${sum} de senaste 16 veckorna` }, days.map((d, i) => h('i', { class: counted[i], title: `${short(d)}: ${say(x, counted[i])}${x.kind === 'do' && x.logs[d] && x.unit ? ` (${nf(x.logs[d])} ${x.unit})` : x.kind === 'sleep' && x.logs[d] ? ` (${hm(x.logs[d] * 60)})` : ''}` }))),
      h('div', { class: 'muted legend' }, `${sum} de senaste 16 veckorna`))
  }) : [none()]))
}

// ---------- träning ----------
const panel = (title, kids, cls = '') => h('div', { class: `panel ${cls}` }, h('h2', {}, title), kids)
function renderTraining() {
  const weeks = Array.from({ length: 12 }, (_, i) => add(monday(S.today), (i - 11) * 7))
  const label = w => `Veckan från ${short(w)}`
  const out = [], health = []
  if (S.gymDays.length) {
    out.push(panel('Träningspass per vecka', chart(weeks.map((w, i) => ({ label: label(w), tick: short(w), value: S.gymDays.filter(d => monday(d) === w).length })),
      { name: 'Pass', fmt: v => plural(v, 'pass', 'pass'), axis: v => nf(v), goal: S.gym?.per_week, goalLabel: `Mål ${S.gym?.per_week}` })))
  } else out.push(panel('Träning', h('p', { class: 'empty' }, 'Bocka av träningen på sidan I dag så växer statistiken här.'), 'wide'))

  const since = add(S.today, -27)
  const split = TYPES.map(t => [t, S.gymDays.filter(d => d >= since && S.gymTypes[d]?.includes(t)).length])
  const top = Math.max(...split.map(([, n]) => n))
  if (top) out.push(panel('Vad du tränat senaste 4 veckorna', h('div', { class: 'split-bars' }, split.map(([t, n]) => h('div', {}, h('span', {}, t),
    h('progress', { max: top, value: n, 'aria-hidden': 'true' }), h('b', {}, String(n)))))))

  const series = (metric, title, n, { scale = 1, ...opts }) => {
    const src = S.health[metric]
    const days = Array.from({ length: n }, (_, i) => add(S.today, i - n + 1))
    if (!src || !days.some(d => src[d] != null)) return
    health.push(panel(title, chart(days.map(d => ({ label: long(d), tick: short(d), value: src[d] == null ? null : src[d] * scale })), { name: title, ...opts })))
  }
  series('steps', 'Steg', 30, { fmt: v => `${nf(v)} steg`, axis: v => nf(v) })
  const nightGoal = S.habits.find(x => x.kind === 'sleep' && !x.archived)?.target
  series('sleep', 'Sömn', 30, { goal: nightGoal, goalLabel: `Mål ${nightGoal} h`, scale: 1 / 60, fmt: v => hm(Math.round(v * 60)), axis: v => `${nf(v)} h` })
  series('rhr', 'Vilopuls', 90, { type: 'line', fmt: v => `${nf(v)} slag/min`, axis: v => nf(v) })
  series('hrv', 'Pulsvariation (HRV)', 90, { type: 'line', fmt: v => `${nf(v)} ms`, axis: v => nf(v) })
  series('azm', 'Aktiva zonminuter', 30, { fmt: v => `${nf(v)} min`, axis: v => nf(v) })
  series('weight', 'Vikt', 90, { type: 'line', fmt: v => `${nf(v)} kg`, axis: v => nf(v) })

  if (S.workouts.length) out.push(panel('Senaste passen', h('div', { class: 'list' }, S.workouts.slice(0, 15).map(w => {
    const min = w.start && w.end ? Math.round((w.end - w.start) / 60e3) : 0
    const facts = [w.types.join(', '), min && `${min} min`, w.km && `${nf(w.km, 2)} km`, w.hr && `puls ${w.hr}`].filter(Boolean).join(' · ')
    const cells = [h('span', { class: 'when muted' }, day(w.date, { weekday: 'short', day: 'numeric', month: 'short' })),
      h('b', {}, w.name), h('span', { class: 'muted' }, facts)]
    return h('div', { class: 'workout flat' }, cells)
  })), 'wide'))
  $('tip').hidden = true
  $('views').hidden = !health.length
  if (!health.length) shown = 'gym'
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === shown)
  $('training').replaceChildren(...(shown === 'gym' ? out : health))
}

// ---------- citat ----------
const QUOTE_DAYS = 30
let quoteBack = 0
function renderQuote() {
  const date = add(S.today, -quoteBack), q = quoteFor(date), size = q.text.length < 100 ? 'big' : q.text.length < 260 ? 'mid' : ''
  $('quote-day').textContent = quoteBack === 0 ? 'I dag' : quoteBack === 1 ? 'I går' : short(date)
  $('quote-text').className = size
  $('quote-text').replaceChildren(...q.text.split('\n').map(t => h('p', {}, t)))
  $('quote-name').textContent = q.name
  $('quote-source').textContent = q.source
  $('quote-about').textContent = q.about
  $('quote-next').disabled = !quoteBack
  $('quote-prev').disabled = quoteBack >= QUOTE_DAYS
}

// ---------- block ----------
// page är sidan som ligger överst. Den skrivs in i datan först när det står något på den.
const blank = () => ({ id: crypto.randomUUID(), text: '', strokes: [], created: Date.now() })
const used = p => !!(p.text.trim() || p.strokes?.length)
const LINE = 32, DRAFT = 'dashboard-utkast'
let saveTimer, saving = Promise.resolve()
function renderNotes() {
  // Det som skrivs just nu är nyare än det sparade
  const saved = page && S.notes.find(n => n.id === page.id)
  if (!page || (!saved && used(page) && !saveTimer)) page = { ...(S.notes[0] ?? blank()) }
  else if (saved && !saveTimer && document.activeElement !== $('page-text')) page = { ...saved }
  drawPage()
}
const pageIndex = () => S.notes.findIndex(n => n.id === page.id)
function drawPage() {
  const i = pageIndex(), box = $('page-text'), total = S.notes.length + (i < 0 ? 1 : 0)
  if (box.value !== page.text) box.value = page.text
  $('page-date').textContent = new Date(page.created).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  $('page-no').textContent = `${Math.max(i, 0) + 1} av ${total}`
  $('page-newer').disabled = i <= 0
  $('page-older').disabled = i + 1 >= S.notes.length
  pageButtons()
  $('pad').dataset.under = Math.min(3, total - 1 - Math.max(i, 0))
  fit()
}
function pageButtons() {
  $('page-new').disabled = pageIndex() < 0 && !used(page)
  $('page-tear').hidden = !used(page)
  $('pen-undo').disabled = past.id !== page.id || !past.list.length
}
/** Något på sidan ändrades: lägg undan ett utkast direkt och spara strax. */
function changed() {
  try { localStorage.setItem(DRAFT, JSON.stringify(page)) } catch { localStorage.removeItem(DRAFT) } // fullt: ett gammalt utkast får inte ligga kvar
  clearTimeout(saveTimer)
  saveTimer = setTimeout(savePage, 400)
  pageButtons()
}

// Ritandet: streck ligger i ett eget lager över texten. past är ögonblicksbilder av sidan för Ångra.
let drawing = false, pen = 'ink', thick = false, erasing = false, live = null, past = { id: null, list: [] }
const strokeEl = s => svgEl('path', { class: `stroke ${s.c}`, d: strokePath(s.p), 'stroke-width': s.w })
function renderDrawing() {
  const width = $('paper').clientWidth, strokes = page.strokes ?? [], g = $('drawing').firstElementChild
  if (!width) return
  let low = 0
  for (const { p } of strokes) for (let i = 1; i < p.length; i += 2) low = Math.max(low, p[i])
  $('paper').style.setProperty('--drawn', `${Math.ceil(low * width / 1000) + 120}px`)
  g.setAttribute('transform', `scale(${width / 1000})`)
  g.replaceChildren(...strokes.map(strokeEl), ...(live ? [live.el] : []))
}
function remember() {
  if (past.id !== page.id) past = { id: page.id, list: [] }
  past.list.push(page.strokes ?? [])
  if (past.list.length > 100) past.list.shift()
}
function setDrawing(on) {
  drawing = on
  $('paper').classList.toggle('drawing', on)
  $('pens').hidden = !on
  $('draw').textContent = on ? 'Skriv' : 'Rita'
  if (on) $('page-text').blur()
  renderPens()
}
function renderPens() {
  for (const b of document.querySelectorAll('[data-pen]')) b.setAttribute('aria-pressed', !erasing && b.dataset.pen === pen)
  $('pen-thick').setAttribute('aria-pressed', thick)
  $('pen-erase').setAttribute('aria-pressed', erasing)
}
const thumb = strokes => {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
  for (const { p } of strokes) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]) }
  const svg = svgEl('svg', { viewBox: `${x0 - 20} ${y0 - 20} ${x1 - x0 + 40} ${y1 - y0 + 40}`, 'aria-hidden': 'true' })
  svg.append(...strokes.map(strokeEl))
  return svg
}
/** Pappret växer med texten, hela rader i taget. */
function fit() {
  const box = $('page-text')
  if (!page || !box.clientWidth) return // datan är inte läst än, eller en annan flik visas
  box.style.height = 'auto'
  box.style.height = `${Math.ceil(box.scrollHeight / LINE) * LINE}px`
  renderDrawing()
}
function savePage() {
  if (!saveTimer) return saving
  clearTimeout(saveTimer)
  saveTimer = null
  const copy = { ...page }
  return saving = saving.then(async () => { if (await act('saveNote', copy) && !saveTimer) localStorage.removeItem(DRAFT) })
}
/** Skrivet som inte hann in i datan innan sidan stängdes. */
async function rescueDraft() {
  const draft = JSON.parse(localStorage.getItem(DRAFT) ?? 'null')
  if (!draft) return
  await update(doc => { actions.saveNote(doc, today(), draft) })
  localStorage.removeItem(DRAFT)
}
async function turnTo(next, how) {
  await savePage()
  if (!next) return
  await flip($('paper'), how, () => { page = { ...next }; drawPage() })
}
function renderPages() {
  const q = $('pages-find').value.trim().toLocaleLowerCase('sv'), hits = S.notes.filter(n => n.text.toLocaleLowerCase('sv').includes(q))
  $('pages').replaceChildren(...(hits.length ? hits.map(n => {
    const [first, ...rest] = n.text.trim().split('\n')
    return h('button', { onclick: () => { $('pages-dialog').close(); page = { ...n }; drawPage(); scrollTo(0, 0) } }, n.strokes?.length && thumb(n.strokes), h('b', {}, first || 'Teckning'), h('small', {}, [short(dayOf(new Date(n.created))), rest.join(' ').trim()].filter(Boolean).join(' · ')))
  }) : [h('p', { class: 'empty' }, q ? 'Inga sidor innehåller det.' : 'Blocket är tomt.')]))
}

// ---------- inställningar ----------
const when = ms => new Date(ms).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })
function renderSettings() {
  const g = S.google
  $('backup-due').hidden = !S.backupDue
  $('google-status').textContent = g.error || (g.at ? `Synkad ${when(g.at)}. Google kan be dig logga in igen när du synkar.` : 'Hämtar steg, sömn, puls, vikt och aktiviteter från din Fitbit.')
  $('google-status').classList.toggle('error', !!g.error)
  $('google-sync').hidden = $('google-off').hidden = !g.clientId
  $('google-origin').textContent = location.origin
  $('google-redirect').textContent = redirectUri()
}

// ---------- dialoger ----------
let editing = null
function openTask(x) {
  editing = x
  for (const [id, v] of [['title', x.title], ['date', x.due_date], ['time', x.due_time], ['repeat', x.repeat], ['notes', x.notes]]) $(`task-${id}`).value = v ?? ''
  $('task-form').querySelector('.error').textContent = ''
  $('task-dialog').showModal()
}
const kind = () => document.querySelector('[name=kind]:checked').value
function kindFields() {
  const k = kind()
  $('do-fields').hidden = !['do', 'sleep'].includes(k)
  $('unit-field').hidden = k === 'sleep'
  $('target-label').textContent = k === 'sleep' ? 'Mål per natt, timmar' : 'Mål per dag'
  $('week-fields').hidden = k === 'avoid'
  $('avoid-fields').hidden = k !== 'avoid' || !!editing
}
function openHabit(x = null) {
  editing = x
  $('habit-heading').textContent = x ? 'Ändra vana' : 'Ny vana'
  $('habit-name').value = x?.name ?? ''
  $(`habit-${x?.kind ?? 'do'}`).checked = true
  for (const [id, v] of [['target', x?.target ?? 1], ['unit', x?.unit], ['week', x?.per_week ?? 7], ['start', x?.start_date ?? S.today]]) $(`habit-${id}`).value = v ?? ''
  $('habit-start').max = S.today
  $('habit-archive').hidden = $('habit-delete').hidden = !x
  $('habit-archive').textContent = x?.archived ? 'Återställ' : 'Arkivera'
  $('habit-form').querySelector('.error').textContent = ''
  kindFields()
  $('habit-dialog').showModal()
}
const on = (id, type, fn) => $(id).addEventListener(type, fn)
holdButton($('miss-break'), {
  time: () => Math.min(4000, 1200 + miss.before * 100), shake: $('miss-count'), done: breakStreak,
  short: () => { $('miss-hint').textContent = 'Du släppte. Sviten är kvar.' },
})
const submit = (id, fn) => on(id, 'submit', e => { e.preventDefault(); fn(e.target.querySelector('.error')) })

for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close())
for (const r of document.querySelectorAll('[name=kind]')) r.addEventListener('change', kindFields)
on('new-habit', 'click', () => openHabit())
on('week-prev', 'click', () => { back++; renderHabits() })
on('week-next', 'click', () => { back--; renderHabits() })
// Datumfälten hålls undan i mobilen tills man börjat skriva
function quickState() {
  $('quick').classList.toggle('filled', !!($('quick-title').value || $('quick-date').value || $('quick-time').value))
  for (const [id, d] of [['quick-today', today()], ['quick-tomorrow', add(today(), 1)]]) $(id).setAttribute('aria-pressed', $('quick-date').value === d)
}
on('quick', 'input', quickState)
for (const [id, n] of [['quick-today', 0], ['quick-tomorrow', 1]]) {
  on(id, 'click', () => { const d = add(today(), n); $('quick-date').value = $('quick-date').value === d ? '' : d; quickState() })
}
for (const b of $('views').children) b.addEventListener('click', () => { shown = b.dataset.view; renderTraining() })
submit('quick', async () => {
  if (await act('addTask', { title: $('quick-title').value, due_date: $('quick-date').value, due_time: $('quick-time').value })) { $('quick').reset(); quickState(); $('quick-title').focus() }
})
submit('task-form', async error => {
  const v = k => $(`task-${k}`).value
  if (await act('editTask', editing.id, { title: v('title'), due_date: v('date'), due_time: v('time'), repeat: v('repeat'), notes: v('notes') }, error)) $('task-dialog').close()
})
on('task-delete', 'click', async () => {
  if (confirm(`Ta bort "${editing.title}"?`) && await act('deleteTask', editing.id)) $('task-dialog').close()
})
submit('habit-form', async error => {
  const v = k => $(`habit-${k}`).value, k = kind()
  const body = { name: v('name'), kind: k, target: v('target'), unit: v('unit'), per_week: v('week'), start_date: editing?.start_date ?? (k === 'avoid' ? v('start') : null) }
  if (await (editing ? act('editHabit', editing.id, body, error) : act('addHabit', body, error))) $('habit-dialog').close()
})
on('habit-archive', 'click', async () => { if (await act('archiveHabit', editing.id, !editing.archived)) $('habit-dialog').close() })
on('habit-delete', 'click', async () => {
  if (confirm(`Ta bort "${editing.name}" och all historik? Arkivera i stället om du vill behålla den.`) && await act('deleteHabit', editing.id)) $('habit-dialog').close()
})

for (const id of ['sleep-h', 'sleep-m']) on(id, 'input', nightSum)
const saveNight = async (minutes, error) => {
  const { x, date } = night, allBefore = dueToday().every(isDone)
  if (!await act('setSleep', x.id, date, minutes, error)) return
  $('sleep-dialog').close()
  celebrate(x, date, allBefore)
}
submit('sleep-form', error => saveNight(typedSleep(), error))
on('sleep-clear', 'click', () => saveNight(null, $('sleep-form').querySelector('.error')))

on('page-text', 'input', e => {
  page.text = e.target.value
  changed()
  fit()
})
on('page-text', 'blur', savePage)
on('paper', 'click', e => { if (e.target === $('paper') && !drawing) $('page-text').focus() })

on('quote-prev', 'click', () => { quoteBack++; renderQuote() })
on('quote-next', 'click', () => { quoteBack--; renderQuote() })
on('draw', 'click', () => setDrawing(!drawing))
on('pen-thick', 'click', () => { thick = !thick; erasing = false; renderPens() })
on('pen-erase', 'click', () => { erasing = !erasing; renderPens() })
for (const b of document.querySelectorAll('[data-pen]')) b.addEventListener('click', () => { pen = b.dataset.pen; erasing = false; renderPens() })
on('pen-undo', 'click', () => { page.strokes = past.list.pop(); changed(); renderDrawing() })

// Ett finger ritar, två bläddrar i höjdled
const fingers = new Map()
let scrolling = false
const half = n => Math.round(n * 2) / 2
function penAt(e) {
  const box = $('drawing').getBoundingClientRect(), k = 1000 / box.width
  return [half((e.clientX - box.left) * k), half((e.clientY - box.top) * k), k]
}
function erase(e) {
  const [x, y, k] = penAt(e), left = page.strokes.filter(s => !strokeHit(s, x, y, 10 * k))
  if (left.length === page.strokes.length) return
  if (!live.hit) { live.hit = true; remember() }
  page.strokes = left
  renderDrawing()
}
on('drawing', 'pointerdown', e => {
  if (e.button) return
  e.preventDefault()
  fingers.set(e.pointerId, e.clientY)
  $('drawing').setPointerCapture(e.pointerId)
  if (fingers.size > 1) { scrolling = true; const hit = live?.hit; live = null; if (hit) changed(); renderDrawing(); return }
  page.strokes ??= []
  const [x, y, k] = penAt(e)
  live = { c: pen, w: half((thick ? 7 : 2.5) * k), p: [x, y] }
  live.el = erasing ? '' : strokeEl(live)
  live.erasing = erasing
  if (erasing) erase(e); else $('drawing').firstElementChild.append(live.el)
})
on('drawing', 'pointermove', e => {
  if (!fingers.has(e.pointerId)) return
  if (scrolling) { scrollBy(0, (fingers.get(e.pointerId) - e.clientY) / fingers.size); fingers.set(e.pointerId, e.clientY); return }
  if (!live) return
  for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
    if (live.erasing) { erase(c); continue }
    const [x, y, k] = penAt(c)
    if (Math.hypot(x - live.p.at(-2), y - live.p.at(-1)) >= 1.5 * k) live.p.push(x, y)
  }
  if (!live.erasing) live.el.setAttribute('d', strokePath(live.p))
})
function penUp(e) {
  if (!fingers.delete(e.pointerId)) return
  if (scrolling) { scrolling = fingers.size > 0; return }
  const s = live
  live = null
  if (!s) return
  if (!s.erasing) { remember(); page.strokes = [...page.strokes, { c: s.c, w: s.w, p: s.p }] }
  if (!s.erasing || s.hit) changed()
  renderDrawing()
}
on('drawing', 'pointerup', penUp)
on('drawing', 'pointercancel', penUp)
on('page-newer', 'click', () => turnTo(S.notes[pageIndex() - 1], 'back'))
on('page-older', 'click', () => turnTo(S.notes[pageIndex() + 1], 'over'))
on('page-new', 'click', () => {
  // Skrivbar på en gång: iPhone visar bara tangentbordet om fältet väljs direkt vid trycket
  savePage()
  flip($('paper'), 'back', () => { page = blank(); drawPage(); if (!drawing) $('page-text').focus({ preventScroll: true }) })
})
on('page-all', 'click', async () => { await savePage(); $('pages-find').value = ''; renderPages(); $('pages-dialog').showModal() })
on('pages-find', 'input', renderPages)
on('page-tear', 'click', async () => {
  await savePage()
  const torn = { ...page }, i = pageIndex()
  await tear($('paper'))
  if (!await act('saveNote', { ...torn, text: '', strokes: [] })) return
  page = { ...(S.notes[Math.min(i, S.notes.length - 1)] ?? blank()) }
  drawPage()
  toast('Sidan är avriven.', { label: 'Ångra', run: async () => { await savePage(); if (await act('saveNote', torn)) { page = { ...torn }; drawPage() } } })
})
addEventListener('resize', fit)
document.fonts?.ready.then(fit)
document.addEventListener('visibilitychange', () => { if (document.hidden) savePage() })
addEventListener('pagehide', savePage)

// Byt till giltiga värden i dolda fält, annars stoppar webbläsaren formuläret utan att säga varför
for (const r of document.querySelectorAll('[name=kind]')) r.addEventListener('change', () => { $('habit-target').value = kind() === 'sleep' ? 7 : 1; if (!editing) $('habit-week').value = kind() === 'gym' ? 3 : 7 })

async function syncGoogle() {
  const token = currentToken()
  if (!token) return startLogin(S.google.clientId)
  $('google-sync').disabled = true
  try {
    const apply = await fetchGoogle(token, S.google.synced, today())
    await update(doc => { apply(doc) })
    await load()
    if (!S.google.error) toast('Fitbit-datan är uppdaterad.')
  } catch (e) { toast(e.message) } finally { $('google-sync').disabled = false }
}
submit('google-form', async () => {
  const id = $('google-id').value.trim()
  await update(doc => { doc.google.clientId = id })
  startLogin(id)
})
on('google-sync', 'click', syncGoogle)
on('google-off', 'click', async () => {
  if (!confirm('Koppla från Google Health? Hämtad hälsodata tas bort härifrån.')) return
  forgetToken()
  await update(doc => { doc.google = { clientId: '', at: null, error: null, synced: null }; doc.health.google = {}; doc.workouts.google = [] })
  await load()
})

const file = (id, fn) => on(id, 'change', async e => {
  const f = e.target.files[0]
  if (!f) return
  try { await fn(await f.text()) } catch (err) { toast(err.message) }
  e.target.value = ''
})
file('restore', async text => {
  const doc = parseBackup(text, today())
  if (!confirm('Ersätta allt på den här enheten med kopian?')) return
  page = null
  localStorage.removeItem(DRAFT)
  await update(() => ({ replace: doc }))
  await load()
  toast('Kopian är inläst.')
})
on('backup', 'click', async () => {
  const name = `dashboard-${today()}.json`, type = 'application/json'
  const copy = new File([JSON.stringify({ ...await read(), backupDay: today() })], name, { type })
  // På hemskärmen i iPhone är delningsmenyn det säkra sättet att spara en fil
  if (navigator.standalone && navigator.canShare?.({ files: [copy] })) {
    try { await navigator.share({ files: [copy] }) } catch (e) {
      if (e.name !== 'AbortError') toast('Kopian kunde inte sparas. Försök igen.')
      return
    }
  } else {
    const url = URL.createObjectURL(copy)
    h('a', { href: url, download: name }).click()
    setTimeout(() => URL.revokeObjectURL(url), 60e3)
  }
  await update(doc => { doc.backupDay = today() })
  await load()
})

// ---------- navigering och start ----------
function route() {
  if (back) { back = 0; renderHabits() }
  const id = ['idag', 'traning', 'vanor', 'citat', 'block', 'installningar'].find(x => `#${x}` === location.hash) ?? 'idag'
  for (const s of document.querySelectorAll('main>section')) s.hidden = s.id !== `sida-${id}`
  for (const a of document.querySelectorAll('nav a')) a.hash === `#${id}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')
  document.body.dataset.page = id
  fit()
  scrollTo(0, 0)
}
const login = finishLogin()
addEventListener('hashchange', route)
route()
const refresh = () => {
  // Rita inte om mitt i en inmatning
  if (!document.hidden && !document.activeElement?.closest?.('#habits-today input, #page-text, dialog')) load().catch(() => {})
}
document.addEventListener('visibilitychange', refresh)
if ('serviceWorker' in navigator) {
  const updating = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) toast('Det finns en ny version.', { label: 'Ladda om', run: () => location.reload() })
  })
  navigator.serviceWorker.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}) })
  }, () => {})
}
// Nytt dygn, och uppgifter vars klockslag passerat. Öppnade pass och tabeller på andra sidor lämnas i fred.
setInterval(() => { if (!$('sida-idag').hidden || S?.today !== today()) refresh() }, 60_000)
navigator.storage?.persist?.().then(ok => {
  $('storage').textContent = ok ? 'Webbläsaren har lovat att inte rensa datan på egen hand.' : 'Webbläsaren kan rensa datan om den får ont om plats. Lägg sidan på hemskärmen och spara kopior.'
}, () => {})
rescueDraft().then(load).then(() => {
  if (login?.error) toast(login.error); else if (login) syncGoogle()
}, () => toast('Webbläsaren tillåter inte att data sparas här. Privat läge kan vara orsaken.'))
