// Lugn: två andningsövningar och en övning för sinnena. Inget sparas, så sidan fungerar även där ingen data finns.
import { breath } from './logic.js'

const $ = id => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)')
// Varje steg är [text, sekunder, vattnets nivå när steget är slut]
const EXERCISES = {
  stress: { rounds: 12, steps: [['Andas in', 4, 1], ['Andas ut', 6, 0]], end: ['Bra gjort', 'Andas som vanligt igen. Känn efter en stund innan du går vidare.'] },
  skroll: { rounds: 7, steps: [['Andas in', 2, .75], ['Lite till', 1, 1], ['Långsamt ut', 6, 0]], end: ['Du väntade ut det', 'Lägg mobilen utom räckhåll och gör det du egentligen ville göra.'] },
}
const SENSES = [[5, 'saker du kan se'], [4, 'saker du kan känna mot huden'], [3, 'ljud du kan höra'], [2, 'dofter du kan känna'], [1, 'smak i munnen']]
const SENSES_END = ['Du är här', 'Andas ut långsamt. Börja om så många gånger du vill.']

let frame = 0, lock = null, last = null, sense = 0
const level = v => { $('tide').style.transform = `translateY(${(1 - v) * 100}%)` }
const say = (big, text, sub = '') => {
  $('calm-big').textContent = big
  if ($('calm-text').textContent !== text) $('calm-text').textContent = text
  $('calm-sub').textContent = sub
}
function show(state) { // menu, run, sense eller end
  $('calm').dataset.state = state
  $('calm-menu').hidden = state !== 'menu'
  $('calm-run').hidden = state === 'menu'
  $('calm-big').setAttribute('aria-hidden', state !== 'sense') // nedräkningen läses inte upp, men antalet saker
  $('calm-next').hidden = state !== 'sense'
  $('calm-again').hidden = state !== 'end'
  $('calm-stop').textContent = state === 'end' ? 'Klar' : 'Avsluta'
}
// Skärmen ska inte slockna mitt i ett andetag. Alla webbläsare kan inte, och då får den göra det.
async function awake() {
  try {
    const mine = await navigator.wakeLock.request('screen')
    if (frame) { lock?.release(); lock = mine } else mine.release()
  } catch { /* fungerar ändå */ }
}
function halt() {
  cancelAnimationFrame(frame)
  frame = 0
  lock?.release().catch(() => {})
  lock = null
}
/** Tillbaka till valen. Körs också när man byter sida. */
export function stopCalm() { halt(); level(.18); show('menu') }

function finish([title, text]) {
  halt(); level(.18); show('end'); say('', title, text)
  $('calm-again').focus({ preventScroll: true })
}
function breathe({ steps, rounds, end }) {
  let at = -3000, before = null // tre sekunder att komma till ro
  show('run')
  const tick = now => {
    // Korta tidssteg: är sidan gömd står övningen still och fortsätter sedan
    at += Math.min(250, now - (before ?? now))
    before = now
    if (at < 0) { level(0); say('', 'Släpp ner axlarna') } else {
      const b = breath(steps, rounds, at)
      if (b.done) return finish(end)
      level(calm.matches ? .18 : b.level)
      say(String(b.left), b.text, b.rounds === 1 ? 'Sista andetaget' : `${b.rounds} andetag kvar`)
    }
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  awake()
}
function senses() {
  if (sense === SENSES.length) return finish(SENSES_END)
  show('sense')
  level(.18 + sense * .16)
  say(String(SENSES[sense][0]), SENSES[sense][1], 'Ta god tid på dig. Säg dem tyst för dig själv.')
}
function start(name) {
  halt()
  last = name
  if (name === 'sinnen') { sense = 0; senses() } else breathe(EXERCISES[name])
  $(name === 'sinnen' ? 'calm-next' : 'calm-stop').focus({ preventScroll: true })
}
for (const b of document.querySelectorAll('[data-calm]')) b.addEventListener('click', () => start(b.dataset.calm))
$('calm-next').addEventListener('click', () => { sense++; senses() })
$('calm-again').addEventListener('click', () => start(last))
$('calm-stop').addEventListener('click', () => { stopCalm(); document.querySelector(`[data-calm=${last}]`).focus({ preventScroll: true }) })
// Låset släpps av sig självt när sidan göms
document.addEventListener('visibilitychange', () => { if (!document.hidden && frame) awake() })
