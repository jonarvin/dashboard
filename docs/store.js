// Sparar dokumentet i webbläsarens IndexedDB. Läs, ändra och skriv sker i en transaktion,
// så att två öppna flikar aldrig skriver över varandra.
import { empty, migrate, VERSION } from './model.js'
import { dayOf } from './logic.js'

const wrap = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
let opening
function open() {
  return opening ??= (() => {
    const r = indexedDB.open('jonarvin-dashboard', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('doc')
    return wrap(r)
  })()
}
export const today = () => dayOf(new Date())

export async function read() {
  const s = (await open()).transaction('doc').objectStore('doc')
  const doc = (await wrap(s.get('doc'))) ?? empty(today())
  if (doc.v === VERSION) return doc
  await update(() => {}) // sparar den konverterade datan en gång
  return read()
}
/** fn får ändra dokumentet eller returnera {replace}. Kastar fn sparas ingenting. */
export async function update(fn) {
  const tx = (await open()).transaction('doc', 'readwrite'), s = tx.objectStore('doc')
  const done = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = () => no(tx.error ?? new Error('Kunde inte spara.')) })
  done.catch(() => {})
  const doc = migrate((await wrap(s.get('doc'))) ?? empty(today()), today())
  let result
  try { result = fn(doc) } catch (e) { tx.abort(); throw e }
  s.put(result?.replace ?? doc, 'doc')
  await done
  return result
}
