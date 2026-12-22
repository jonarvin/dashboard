import { chart, h } from './chart.js'

const $ = id => document.getElementById(id)
let S = null, exercise = null, toastTimer

// ---------- hjälpare ----------
const parse = d => new Date(d + 'T12:00:00')
const day = (d, o) => parse(d).toLocaleDateString('sv-SE', o)
const add = (d, n) => { const x = parse(d); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
const monday = d => add(d, -((parse(d).getDay() + 6) % 7))
const short = d => day(d, { day: 'numeric', month: 'short' }).replace('.', '')
const long = d => day(d, { weekday: 'long', day: 'numeric', month: 'long' })
const nf = (v, max = 1) => v.toLocaleString('sv-SE', { maximumFractionDigits: max })
const hm = m => `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

async function api(method, path, body) {
  let res
  try {
    res = await fetch(path, { method, headers: { 'x-dashboard': '1' }, body: body && (body instanceof Blob ? body : JSON.stringify(body)) })
  } catch { throw new Error('Ingen kontakt med servern.') }
  const data = await res.json().catch(() => ({}))
  if (res.status === 401 && path !== '/api/login') { $('main').hidden = true; $('login').hidden = false }
  if (!res.ok) throw new Error(data.error || 'Något gick fel.')
  return data
}
function toast(message, undo) {
  const [span, button] = $('toast').children
  span.textContent = message
  button.hidden = !undo
  button.onclick = () => { $('toast').hidden = true; undo() }
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { $('toast').hidden = true }, undo ? 8000 : 5000)
}
/** Kör en ändring och ritar om. Fel visas där de hör hemma. */
async function act(method, path, body, { error, button } = {}) {
  if (button) button.disabled = true
  if (error) error.textContent = ''
  try {
    const r = await api(method, path, body)
    await load()
    return r
  } catch (e) {
    if (error) error.textContent = e.message; else { toast(e.message); if (S) render() }
  } finally { if (button) button.disabled = false }
}
async function load() {
  S = await api('GET', '/api/state')
  $('login').hidden = true
  $('main').hidden = false
  render()
}
function render() {
  const key = document.activeElement?.dataset?.k
  renderHeader(); renderTasks(); renderHabits(); renderTraining(); renderSettings()
  if (key) document.querySelector(`[data-k="${key}"]`)?.focus({ preventScroll: true })
}

// ---------- översikt ----------
function renderHeader() {
  $('date').textContent = long(S.today)
  const fig = (label, value, note) => h('div', { class: 'fig' }, h('b', {}, value), h('small', {}, label), note)
  const H = S.health, n = S.workouts.filter(w => w.date >= monday(S.today)).length
  const latest = m => Object.keys(H[m] ?? {}).at(-1)
  const out = []
  if (S.google.connected || Object.keys(H).some(k => k !== 'weight')) {
    const sleep = H.sleep?.[S.today], rhr = latest('rhr'), steps = H.steps?.[S.today]
    out.push(fig('steg i dag', steps == null ? '–' : nf(steps)),
      fig('sömn i natt', sleep == null ? '–' : hm(sleep)),
      fig(rhr && rhr !== S.today ? `vilopuls ${short(rhr)}` : 'vilopuls', rhr ? `${H.rhr[rhr]}` : '–'))
  } else out.push(h('p', { class: 'cta' }, 'Steg, sömn och vilopuls visas här när du har ', h('a', { href: '#installningar' }, 'anslutit Google Health'), '.'))
  out.push(fig('pass den här veckan', `${n} av ${S.weeklyGoal}`,
    h('div', { class: 'week', 'aria-hidden': 'true' }, Array.from({ length: S.weeklyGoal }, (_, i) => h('i', { class: i < n && 'on' })))))
  $('figures').replaceChildren(...out)
}

const REPEAT = { daily: 'varje dag', weekdays: 'vardagar', weekly: 'varje vecka', monthly: 'varje månad' }
function renderTasks() {
  const t = S.today, open = S.tasks.filter(x => !x.done_at)
  const groups = [
    ['Försenat', open.filter(x => x.due_date && x.due_date < t)], ['I dag', open.filter(x => x.due_date === t)],
    ['Kommande', open.filter(x => x.due_date > t)], ['Utan datum', open.filter(x => !x.due_date)],
  ]
  const row = x => {
    const when = x.due_date && (x.due_date === t ? '' : x.due_date === add(t, 1) ? 'i morgon' : day(x.due_date, { weekday: 'short', day: 'numeric', month: 'short' }))
    const meta = [[when, x.due_time].filter(Boolean).join(' '), REPEAT[x.repeat], x.notes].filter(Boolean).join(' · ')
    return h('div', { class: x.done_at ? 'task done' : 'task' },
      h('button', { class: 'check', role: 'checkbox', 'aria-checked': x.done_at ? 'true' : 'false', 'aria-label': x.title, 'data-k': `t${x.id}`, onclick: () => act('POST', `/api/tasks/${x.id}/done`, { done: !x.done_at }) }),
      h('button', { class: 'open', disabled: !!x.done_at, onclick: () => openTask(x) }, x.title, meta && h('small', {}, meta)))
  }
  const done = S.tasks.filter(x => x.done_at).sort((a, b) => b.done_at - a.done_at)
  $('tasks').replaceChildren(
    ...(open.length ? [] : [h('p', { class: 'empty' }, 'Inget att göra just nu. Sätt en tid på en uppgift så får du en påminnelse.')]),
    ...groups.filter(([, l]) => l.length).flatMap(([name, l]) => [h('h3', { class: name === 'Försenat' && 'late' }, name), ...l.map(row)]),
    ...(done.length ? [h('details', { id: 'done', open: $('done')?.open }, h('summary', {}, `Klart senaste veckan (${done.length})`), done.map(row))] : []))
}

// ---------- vanor ----------
const cell = (x, d) => {
  if (x.kind === 'avoid') return d < x.start_date ? 'none' : x.logs[d] ? 'slip' : 'on'
  return !x.logs[d] ? '' : x.logs[d] >= x.target ? 'on' : 'part'
}
const CELL = { none: 'före start', slip: 'återfall', on: 'klart', part: 'påbörjat', '': 'inte gjort' }
const say = (x, c) => (x.kind === 'avoid' && c === 'on' ? 'höll' : CELL[c])
const log = (x, date, value) => act('POST', `/api/habits/${x.id}/log`, { date, value })
async function slip(x, d) {
  const had = !!x.logs[d]
  await log(x, d, had ? 0 : 1)
  toast(had ? 'Återfallet är borttaget.' : 'Noterat. Räkningen börjar om, men din längsta svit står kvar.', () => log(x, d, had ? 1 : 0))
}
function streakText(x) {
  const unit = n => (x.streakUnit === 'veckor' ? plural(n, 'vecka', 'veckor') : plural(n, 'dag', 'dagar'))
  if (x.kind === 'avoid') return `${unit(x.streak)} i rad${x.best > x.streak ? `, längst ${x.best}` : ''}`
  const goal = x.per_week < 7 ? `${x.thisWeek} av ${x.per_week} den här veckan` : ''
  const run = x.streak ? `${unit(x.streak)} i rad${x.best > x.streak ? `, längst ${x.best}` : ''}` : x.best ? `Längst ${unit(x.best)}` : ''
  return [goal, run].filter(Boolean).join(' · ') || 'Börja i dag'
}
function habitRow(x) {
  const t = S.today, v = x.logs[t] ?? 0, simple = x.target === 1 && !x.unit
  const control = x.kind === 'avoid'
    ? h('button', { 'data-k': `h${x.id}`, onclick: () => slip(x, t) }, v ? 'Ångra återfall' : 'Återfall i dag')
    : simple
      ? h('button', { class: 'check', role: 'checkbox', 'aria-checked': v ? 'true' : 'false', 'aria-label': `${x.name} i dag`, 'data-k': `h${x.id}`, onclick: () => log(x, t, v ? 0 : 1) })
      : h('div', { class: 'amount' }, h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: v || null, placeholder: '0', 'aria-label': `${x.name} i dag`, 'data-k': `h${x.id}`,
        onchange: e => log(x, t, Number(e.target.value) || 0) }), h('span', { class: 'muted' }, `av ${nf(x.target)} ${x.unit}`))
  return h('div', { class: 'habit' },
    h('div', { class: 'htop' }, h('div', {}, h('div', { class: 'name' }, x.name), h('div', { class: 'muted' }, streakText(x))), control),
    h('div', { class: 'days' }, Array.from({ length: 7 }, (_, i) => {
      const d = add(t, i - 6), c = cell(x, d)
      return h('button', { class: c, disabled: c === 'none', 'data-k': `h${x.id}-${d}`, 'aria-label': `${x.name} ${long(d)}: ${say(x, c)}. Tryck för att ändra.`,
        onclick: () => (x.kind === 'avoid' ? slip(x, d) : log(x, d, c === 'on' ? 0 : x.target)) },
      day(d, { weekday: 'short' }).slice(0, 2), h('span', {}, c === 'on' ? '✓' : c === 'slip' ? '✕' : String(parse(d).getDate())))
    })))
}
function renderHabits() {
  const active = S.habits.filter(x => !x.archived)
  const none = () => h('div', { class: 'empty' }, h('p', {}, 'Lägg till något du vill göra, som att läsa 20 minuter, eller något du vill avstå från.'),
    h('div', { class: 'buttons' }, h('button', { class: 'primary', onclick: () => openHabit() }, 'Lägg till en vana')))
  $('habits-today').replaceChildren(...(active.length ? active.map(habitRow) : [none()]))
  const first = add(monday(S.today), -15 * 7)
  $('habits-all').replaceChildren(...(S.habits.length ? S.habits.map(x => {
    const days = Array.from({ length: 16 * 7 }, (_, i) => add(first, i)).filter(d => d <= S.today)
    const counted = days.map(d => cell(x, d))
    const hits = counted.filter(c => c === (x.kind === 'avoid' ? 'slip' : 'on')).length
    const sum = x.kind === 'avoid' ? plural(hits, 'återfall', 'återfall') : `${plural(hits, 'dag', 'dagar')} klara`
    return h('div', { class: 'habit' },
      h('div', { class: 'htop' }, h('div', {}, h('div', { class: 'name' }, x.name + (x.archived ? ' (arkiverad)' : '')), h('div', { class: 'muted' }, streakText(x))),
        h('button', { onclick: () => openHabit(x), 'aria-label': `Ändra ${x.name}` }, 'Ändra')),
      h('div', { class: 'grid12', role: 'img', 'aria-label': `${sum} de senaste 16 veckorna` }, days.map((d, i) => h('i', { class: counted[i], title: `${short(d)}: ${say(x, counted[i])}${x.kind === 'do' && x.logs[d] && x.unit ? ` (${nf(x.logs[d])} ${x.unit})` : ''}` }))),
      h('div', { class: 'muted legend' }, `${sum} de senaste 16 veckorna`))
  }) : [none()]))
}

// ---------- träning ----------
const panel = (title, kids, cls = '') => h('div', { class: `panel ${cls}` }, h('h2', {}, title), kids)
function renderTraining() {
  const weeks = Array.from({ length: 12 }, (_, i) => add(monday(S.today), (i - 11) * 7))
  const per = weeks.map(w => S.workouts.filter(x => monday(x.date) === w))
  const label = w => `Veckan från ${short(w)}`
  const out = []
  if (S.workouts.length) {
    out.push(panel('Pass per vecka', chart(weeks.map((w, i) => ({ label: label(w), tick: short(w), value: per[i].length })),
      { name: 'Pass', fmt: v => plural(v, 'pass', 'pass'), axis: v => nf(v), goal: S.weeklyGoal, goalLabel: `Mål ${S.weeklyGoal}` })))
    const vol = per.map(l => l.reduce((n, x) => n + x.volume, 0))
    if (vol.some(Boolean)) out.push(panel('Lyft volym per vecka', chart(weeks.map((w, i) => ({ label: label(w), tick: short(w), value: vol[i] })),
      { name: 'Volym', fmt: v => `${nf(v / 1000)} ton`, axis: v => `${nf(v / 1000)} t` })))
  } else out.push(panel('Träning', h('p', { class: 'empty' }, 'Här syns passen och hur styrkan utvecklas. ', h('a', { href: '#installningar' }, 'Anslut openGym eller Google Health'), ' för att komma igång.'), 'wide'))

  if (S.exercises.length) {
    const x = S.exercises.find(e => e.id === exercise) ?? S.exercises[0]
    const rm = x.metric === '1rm', a = x.points[0].value, b = x.points.at(-1).value, diff = Math.round((b - a) * 10) / 10
    // En plats per dag, så att uppehåll syns som uppehåll
    const at = new Map(x.points.map(p => [p.date, p.value])), days = []
    for (let d = x.points[0].date; d <= x.points.at(-1).date; d = add(d, 1)) days.push(d)
    const select = h('select', { id: 'exercise', 'data-k': 'exercise', 'aria-label': 'Övning', onchange: e => { exercise = e.target.value; render() } },
      S.exercises.map(e => h('option', { value: e.id, selected: e.id === x.id }, `${e.name[0].toUpperCase()}${e.name.slice(1)} (${plural(e.sessions, 'pass', 'pass')})`)))
    out.push(h('div', { class: 'panel wide' }, h('h2', {}, 'Utveckling per övning'), h('div', { class: 'pick' }, select),
      h('p', { class: 'muted pick' }, `${rm ? 'Uppskattat 1RM' : 'Flest reps i ett set'}${x.points.length > 1 ? `, ${diff > 0 ? '+' : ''}${nf(diff)} ${rm ? 'kg' : 'reps'} sedan ${short(x.points[0].date)}` : ''}`),
      chart(days.map(d => ({ label: long(d), tick: short(d), value: at.get(d) ?? null })), { type: 'line', name: rm ? '1RM' : 'Reps', fmt: v => `${nf(v)} ${rm ? 'kg' : 'reps'}`, axis: v => nf(v) })))
  }

  const series = (metric, title, n, { scale = 1, ...opts }) => {
    const src = S.health[metric]
    const days = Array.from({ length: n }, (_, i) => add(S.today, i - n + 1))
    if (!src || !days.some(d => src[d] != null)) return
    out.push(panel(title, chart(days.map(d => ({ label: long(d), tick: short(d), value: src[d] == null ? null : src[d] * scale })), { name: title, ...opts })))
  }
  series('steps', 'Steg', 30, { fmt: v => `${nf(v)} steg`, axis: v => nf(v) })
  series('sleep', 'Sömn', 30, { scale: 1 / 60, fmt: v => hm(Math.round(v * 60)), axis: v => `${nf(v)} h` })
  series('rhr', 'Vilopuls', 90, { type: 'line', fmt: v => `${nf(v)} slag/min`, axis: v => nf(v) })
  series('hrv', 'Pulsvariation (HRV)', 90, { type: 'line', fmt: v => `${nf(v)} ms`, axis: v => nf(v) })
  series('azm', 'Aktiva zonminuter', 30, { fmt: v => `${nf(v)} min`, axis: v => nf(v) })
  series('weight', 'Vikt', 90, { type: 'line', fmt: v => `${nf(v)} kg`, axis: v => nf(v) })

  if (S.workouts.length) out.push(panel('Senaste passen', h('div', { class: 'list' }, S.workouts.slice(0, 15).map(w => {
    const min = w.start && w.end ? Math.round((w.end - w.start) / 60e3) : 0
    const facts = [min && `${min} min`, w.volume && `${nf(w.volume)} kg`, w.km && `${nf(w.km, 2)} km`, w.hr && `puls ${w.hr}`].filter(Boolean).join(' · ')
    const cells = [h('span', { class: 'when muted' }, day(w.date, { weekday: 'short', day: 'numeric', month: 'short' })),
      h('span', {}, h('b', {}, w.name), w.prs.length ? h('span', { class: 'muted' }, ` ${plural(w.prs.length, 'rekord', 'rekord')}: ${w.prs.join(', ')}`) : null), h('span', { class: 'muted' }, facts)]
    if (!w.entries.length) return h('div', { class: 'workout flat' }, cells)
    const set = s => (s.w ? `${nf(s.w)}×${s.r}` : s.r ? String(s.r) : s.sec ? `${s.sec} s` : s.min ? `${s.min} min` : '✓')
    return h('details', { class: 'workout' }, h('summary', {}, cells), h('ul', {}, w.entries.map(e => h('li', {}, `${e.name}: ${e.sets.map(set).join(', ')}`))))
  })), 'wide'))
  $('tip').hidden = true
  $('training').replaceChildren(...out)
}

// ---------- inställningar ----------
async function subscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  return (await navigator.serviceWorker.ready).pushManager.getSubscription()
}
async function renderSettings() {
  const status = (x, off) => (x.error ? x.error : !x.connected ? off : x.at ? `Ansluten. Synkad ${new Date(x.at).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'Ansluten. Hämtar data …')
  const g = S.google, o = S.opengym
  $('google-status').textContent = status(g, 'Inte ansluten. Hämtar steg, sömn, puls, vikt och aktiviteter från din Fitbit.')
  $('google-status').classList.toggle('error', !!g.error)
  $('google-connect').hidden = !g.configured || (g.connected && !g.error)
  $('google-connect').textContent = g.connected ? 'Anslut igen' : 'Anslut'
  $('google-off').hidden = !g.connected
  $('google-redirect').textContent = g.redirectUri
  $('opengym-status').textContent = status(o, S.workouts.some(w => w.source === 'opengym') ? 'Visar pass från en importerad fil.' : 'Inte ansluten. Hämtar pass, övningar och kroppsvikt.')
  $('opengym-status').classList.toggle('error', !!o.error)
  $('opengym-off').hidden = !o.connected
  if (document.activeElement !== $('goal')) $('goal').value = S.weeklyGoal
  $('logout').hidden = !S.hasLogin

  const ios = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches
  const supported = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window
  const sub = supported ? await subscription() : null
  $('push-status').textContent = supported ? (sub ? 'På för den här enheten.' : Notification.permission === 'denied' ? 'Blockerade i webbläsaren. Tillåt notiser för sidan och försök igen.' : 'Av för den här enheten. Slå på för att få notiser när en uppgift eller vana är dags.')
    : ios ? 'Lägg först till sidan på hemskärmen via Dela, och öppna den därifrån.' : 'Notiser kräver https, eller att du öppnar sidan på localhost.'
  $('push-on').hidden = !supported || !!sub
  $('push-off').hidden = $('push-test').hidden = !sub
}

// ---------- dialoger ----------
let editing = null
function openTask(x) {
  editing = x
  for (const [id, v] of [['title', x.title], ['date', x.due_date], ['time', x.due_time], ['repeat', x.repeat], ['notes', x.notes]]) $(`task-${id}`).value = v ?? ''
  $('task-form').querySelector('.error').textContent = ''
  $('task-dialog').showModal()
}
function kindFields() { $('do-fields').hidden = $('habit-avoid').checked; $('avoid-fields').hidden = !$('habit-avoid').checked }
function openHabit(x = null) {
  editing = x
  $('habit-heading').textContent = x ? 'Ändra vana' : 'Ny vana'
  $('habit-name').value = x?.name ?? ''
  $(x?.kind === 'avoid' ? 'habit-avoid' : 'habit-do').checked = true
  for (const [id, v] of [['target', x?.target ?? 1], ['unit', x?.unit], ['week', x?.per_week ?? 7], ['remind', x?.remind_at], ['start', x?.start_date ?? S.today]]) $(`habit-${id}`).value = v ?? ''
  $('habit-start').max = S.today
  $('habit-archive').hidden = $('habit-delete').hidden = !x
  $('habit-archive').textContent = x?.archived ? 'Återställ' : 'Arkivera'
  $('habit-form').querySelector('.error').textContent = ''
  kindFields()
  $('habit-dialog').showModal()
}
const on = (id, type, fn) => $(id).addEventListener(type, fn)
const submit = (id, fn) => on(id, 'submit', e => { e.preventDefault(); fn(e.submitter, e.target.querySelector('.error')) })

for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close())
for (const r of document.querySelectorAll('[name=kind]')) r.addEventListener('change', kindFields)
on('new-habit', 'click', () => openHabit())
submit('login', async (button, error) => {
  if (await act('POST', '/api/login', { password: $('login-password').value }, { button, error })) $('login-password').value = ''
})
submit('quick', async button => {
  if (await act('POST', '/api/tasks', { title: $('quick-title').value, due_date: $('quick-date').value, due_time: $('quick-time').value }, { button })) { $('quick').reset(); $('quick-title').focus() }
})
submit('task-form', async (button, error) => {
  const v = k => $(`task-${k}`).value
  if (await act('PUT', `/api/tasks/${editing.id}`, { title: v('title'), due_date: v('date'), due_time: v('time'), repeat: v('repeat'), notes: v('notes') }, { button, error })) $('task-dialog').close()
})
on('task-delete', 'click', async () => {
  const x = editing
  if (!confirm(`Ta bort "${x.title}"?`)) return
  if (await act('DELETE', `/api/tasks/${x.id}`)) $('task-dialog').close()
})
submit('habit-form', async (button, error) => {
  const v = k => $(`habit-${k}`).value, avoid = $('habit-avoid').checked
  const body = avoid ? { name: v('name'), kind: 'avoid', start_date: v('start') }
    : { name: v('name'), kind: 'do', target: v('target'), unit: v('unit'), per_week: v('week'), remind_at: v('remind'), start_date: editing?.start_date }
  if (await act(editing ? 'PUT' : 'POST', editing ? `/api/habits/${editing.id}` : '/api/habits', body, { button, error })) $('habit-dialog').close()
})
on('habit-archive', 'click', async () => { if (await act('POST', `/api/habits/${editing.id}/archive`, { archived: !editing.archived })) $('habit-dialog').close() })
on('habit-delete', 'click', async () => {
  if (!confirm(`Ta bort "${editing.name}" och all historik? Arkivera i stället om du vill behålla den.`)) return
  if (await act('DELETE', `/api/habits/${editing.id}`)) $('habit-dialog').close()
})

const go = async p => { try { location.href = (await p).url } catch (e) { toast(e.message) } }
submit('google-form', () => go(api('PUT', '/api/google/client', { id: $('google-id').value, secret: $('google-secret').value })))
on('google-connect', 'click', () => go(api('POST', '/api/google/connect')))
on('google-off', 'click', () => { if (confirm('Koppla från Google Health? Hämtad hälsodata tas bort härifrån.')) act('DELETE', '/api/google') })
submit('opengym-form', async button => {
  if (await act('PUT', '/api/opengym', { url: $('opengym-url').value, token: $('opengym-token').value }, { button })) { $('opengym-form').reset(); $('opengym-setup').open = false; toast('openGym är anslutet.') }
})
on('opengym-off', 'click', () => { if (confirm('Koppla från openGym? Pass som redan hämtats ligger kvar.')) act('DELETE', '/api/opengym') })
on('opengym-file', 'change', async e => {
  const file = e.target.files[0]
  if (!file) return
  const r = await act('POST', '/api/opengym/import', file)
  if (r) toast(`${plural(r.count, 'pass', 'pass')} importerade.`)
  e.target.value = ''
})
submit('goal-form', async button => { if (await act('PUT', '/api/settings', { weeklyGoal: $('goal').value }, { button })) toast('Sparat.') })
on('sync', 'click', async e => { if (await act('POST', '/api/sync', undefined, { button: e.target })) toast(S.google.error || S.opengym.error || 'Klart.') })
on('logout', 'click', () => api('POST', '/api/logout').then(() => location.reload(), e => toast(e.message)))

on('push-on', 'click', async () => {
  try {
    if (await Notification.requestPermission() !== 'granted') return renderSettings()
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: S.push.key })
    await api('POST', '/api/push', { subscription: sub })
  } catch (e) { toast(`Det gick inte att slå på notiser: ${e.message}`) }
  renderSettings()
})
on('push-off', 'click', async () => {
  const sub = await subscription()
  if (sub) { await api('POST', '/api/push/off', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe() }
  renderSettings()
})
on('push-test', 'click', () => api('POST', '/api/push/test').then(r => toast(r.sent ? 'Skickad.' : 'Notisen kunde inte levereras. Se serverns logg.'), e => toast(e.message)))

// ---------- navigering och start ----------
function route() {
  const id = ['idag', 'traning', 'vanor', 'installningar'].find(x => `#${x}` === location.hash) ?? 'idag'
  for (const s of document.querySelectorAll('main>section')) s.hidden = s.id !== `sida-${id}`
  for (const a of document.querySelectorAll('nav a')) a.hash === `#${id}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')
  scrollTo(0, 0)
}
addEventListener('hashchange', route)
route()
const refresh = () => {
  // Rita inte om mitt i en inmatning
  if (!document.hidden && !$('main').hidden && !document.activeElement?.closest?.('#habits-today input, dialog')) load().catch(() => {})
}
document.addEventListener('visibilitychange', refresh)
setInterval(refresh, 5 * 60_000)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
load().catch(e => { if ($('login').hidden) toast(e.message) })
