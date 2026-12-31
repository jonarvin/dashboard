import { normalizeWorkout, isDate } from './logic.js'

const CATALOGUE = 'https://raw.githubusercontent.com/DuarteSantos8/openGym/main/catalogue/exercises/'
const LB = 0.45359237

export function parseExport(text) {
  if (text.startsWith('PK')) throw new Error('Det här är en zip-fil. Packa upp den och välj JSON-filen i den.')
  let state
  try { state = JSON.parse(text) } catch { throw new Error('Filen är inte giltig JSON.') }
  if (!Array.isArray(state?.workouts)) throw new Error('Hittar inga träningspass. Välj JSON-exporten från openGym.')
  return state
}

/** Ersätter tidigare importerade pass med innehållet i exporten. Ger antalet pass. */
export function storeExport(doc, state) {
  const workouts = state.workouts.map(w => normalizeWorkout(w, state.unit)).filter(Boolean)
  doc.workouts.opengym = [...new Map(workouts.map(w => [w.id, w])).values()]
  if (Array.isArray(state.bodyweight)) {
    const k = state.unit === 'lb' ? LB : 1
    doc.health.opengym.weight = Object.fromEntries(state.bodyweight
      .filter(b => isDate(b?.d) && Number(b.w) > 0).map(b => [b.d, Math.round(b.w * k * 10) / 10]))
  }
  for (const x of Array.isArray(state.customEx) ? state.customEx : []) {
    const name = x?.n || x?.name
    if (x?.id != null && name) doc.names[x.id] = String(name).slice(0, 200)
  }
  doc.opengymAt = Date.now()
  return doc.workouts.opengym.length
}

/** Exporten innehåller bara id-nummer. Namnen hämtas en gång från openGyms öppna övningskatalog. */
export async function fetchNames(doc) {
  const ids = new Set(doc.workouts.opengym.flatMap(w => w.entries.map(e => e.id)))
  const queue = [...ids].filter(id => !Object.hasOwn(doc.names, id) && /^\d{4,6}$/.test(id)), found = {}
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let id; (id = queue.pop());) {
      try {
        const res = await fetch(`${CATALOGUE}${id}.json`, { signal: AbortSignal.timeout(10_000) })
        const { name } = res.ok ? await res.json() : {}
        if (name) found[id] = String(name).slice(0, 200)
      } catch { /* nytt försök nästa gång sidan öppnas */ }
    }
  }))
  return found
}
