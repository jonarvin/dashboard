import { normalizeWorkout, isDate } from './logic.js'

const CATALOGUE = 'https://raw.githubusercontent.com/DuarteSantos8/openGym/main/catalogue/exercises/'
const LB = 0.45359237

async function api(db, path) {
  const { url, token } = db.kv('opengym')
  let res
  try {
    // redirect: 'error' så att nyckeln aldrig följer med till en annan adress
    res = await fetch(url + path, { headers: { authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(20_000) })
  } catch { throw new Error('Når inte openGym-servern. Kontrollera adressen.') }
  if (res.status === 401) throw new Error('openGym godkänner inte nyckeln. Den kan ha gått ut, skapa en ny.')
  if (!res.ok) throw new Error(`openGym svarade ${res.status}.`)
  try { return await res.json() } catch { throw new Error('Adressen svarar, men inte som en openGym-server.') }
}

/** Speglar ett openGym-dokument (från API:t eller en JSON-export). */
export function storeState(db, state) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.workouts)) {
    throw new Error('Hittar inga träningspass. Nyckeln behöver läsrätt till Workouts, och en fil ska vara openGyms JSON-export.')
  }
  const workouts = state.workouts.map(w => normalizeWorkout(w, state.unit)).filter(Boolean)
  const k = state.unit === 'lb' ? LB : 1
  db.tx(() => {
    db.run("DELETE FROM workouts WHERE source = 'opengym'")
    for (const w of workouts) db.run("INSERT OR REPLACE INTO workouts VALUES ('opengym', ?, ?, ?)", w.id, w.date, JSON.stringify(w))
    if (Array.isArray(state.bodyweight)) {
      db.run("DELETE FROM health WHERE source = 'opengym'")
      for (const b of state.bodyweight) {
        if (isDate(b?.d) && Number(b.w) > 0) {
          db.run("INSERT OR REPLACE INTO health VALUES ('opengym', 'weight', ?, ?)", b.d, Math.round(b.w * k * 10) / 10)
        }
      }
    }
    for (const x of Array.isArray(state.customEx) ? state.customEx : []) {
      const name = x?.n || x?.name
      if (x?.id != null && name) db.run('INSERT OR REPLACE INTO exercise_names VALUES (?, ?)', String(x.id), String(name).slice(0, 200))
    }
  })
  return workouts.length
}

/** Passen innehåller bara id-nummer. Namnen hämtas en gång från openGyms öppna övningskatalog. */
export async function resolveNames(db) {
  const known = new Set(db.all('SELECT id FROM exercise_names').map(r => r.id))
  const missing = new Set()
  for (const r of db.all("SELECT json FROM workouts WHERE source = 'opengym'")) {
    for (const e of JSON.parse(r.json).entries) if (!known.has(e.id) && /^\d{4,6}$/.test(e.id)) missing.add(e.id)
  }
  const queue = [...missing]
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let id; (id = queue.pop());) {
      try {
        const res = await fetch(`${CATALOGUE}${id}.json`, { signal: AbortSignal.timeout(10_000) })
        if (!res.ok) continue
        const { name } = await res.json()
        if (name) db.run('INSERT OR REPLACE INTO exercise_names VALUES (?, ?)', id, String(name).slice(0, 200))
      } catch { /* nytt försök vid nästa synk */ }
    }
  }))
}

export async function syncOpenGym(db) {
  const { rev } = await api(db, '/api/token/data/rev')
  if (rev == null || rev !== db.kv('opengym_rev')) {
    const doc = await api(db, '/api/token/data')
    if (!doc.state) throw new Error('openGym-profilen är tom. Synka appen mot servern först.')
    storeState(db, doc.state)
    db.setKv('opengym_rev', doc.rev)
  }
  await resolveNames(db)
}
