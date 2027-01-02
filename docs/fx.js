// Belöning och motstånd: konfetti, färgfyllning, håll-in-knapp och siffran som går sönder.
const calm = matchMedia('(prefers-reduced-motion: reduce)')
export const buzz = pattern => { if (!calm.matches) navigator.vibrate?.(pattern) }

/** Konfetti från mitten av ett element. colors: klasser som c0..c5. */
export function burst(el, colors, n = 18, reach = 110) {
  if (calm.matches || !el) return
  const r = el.getBoundingClientRect(), host = document.querySelector('dialog[open]') ?? document.body
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i')
    p.className = `bit ${colors[i % colors.length]}`
    p.style.left = `${r.left + r.width / 2}px`
    p.style.top = `${r.top + r.height / 2}px`
    host.append(p)
    const a = i / n * Math.PI * 2 + Math.random() * .5, d = reach * (.5 + Math.random() * .7)
    const x = Math.cos(a) * d, y = Math.sin(a) * d - reach * .3, spin = Math.random() * 720 - 360
    p.animate([
      { transform: 'translate(-50%,-50%) scale(.3)', opacity: 1 },
      { transform: `translate(${x}px,${y}px) rotate(${spin / 2}deg) scale(1)`, opacity: 1, offset: .45, easing: 'ease-in' },
      { transform: `translate(${x * 1.15}px,${y + reach * 1.3}px) rotate(${spin}deg) scale(.7)`, opacity: 0 },
    ], { duration: 800 + Math.random() * 500, easing: 'cubic-bezier(.1,.8,.3,1)' }).onfinish = () => p.remove()
  }
}
export const sweep = () => document.querySelectorAll('.bit').forEach(p => p.remove())

export function pop(el) {
  if (!calm.matches) el?.animate([{ transform: 'scale(.5)' }, { transform: 'scale(1.3)', offset: .5 }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' })
}
/** Kortet fylls med sin färg från knappen man tryckte på. */
export function flood(card, from) {
  if (calm.matches || !card || !from) return
  const a = card.getBoundingClientRect(), b = from.getBoundingClientRect()
  const at = `${b.left + b.width / 2 - a.left}px ${b.top + b.height / 2 - a.top}px`
  card.animate([{ clipPath: `circle(0 at ${at})` }, { clipPath: `circle(${a.width * 1.2}px at ${at})` }], { duration: 520, easing: 'cubic-bezier(.3,.1,.2,1)', pseudoElement: '::before' })
}

/** Bläddrar i blocket: over viker upp sidan, back lägger tillbaka en. swap byter innehåll däremellan. */
export async function flip(paper, how, swap) {
  if (calm.matches || !paper.clientWidth) return swap()
  const flat = { transform: 'perspective(1400px) rotateX(0)', opacity: 1 }, up = { transform: 'perspective(1400px) rotateX(75deg)', opacity: 0 }
  if (how === 'over') { await paper.animate([flat, up], { duration: 240, easing: 'ease-in' }).finished; swap(); return }
  swap()
  await paper.animate([up, flat], { duration: 260, easing: 'ease-out' }).finished
}
/** River av sidan längs rivkanten. */
export async function tear(paper) {
  buzz([15, 20, 15, 20, 40])
  if (calm.matches) return
  await paper.animate([
    { transform: 'none', opacity: 1 }, { transform: 'translateY(10px) rotate(1.5deg)', opacity: 1, offset: .25 },
    { transform: 'translate(60px,70vh) rotate(14deg)', opacity: 0 },
  ], { duration: 520, easing: 'ease-in' }).finished
}

/** Knapp som måste hållas in hela tiden ut. time() ger millisekunder, shake skakar under tiden. */
export function holdButton(button, { time, shake, done, short }) {
  let running = null, trembling = null
  const stop = () => {
    if (!running) return
    running.cancel(); trembling?.cancel(); running = trembling = null
    short()
  }
  const start = () => {
    if (running || button.disabled) return
    const ms = time()
    running = button.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: ms, pseudoElement: '::before', fill: 'forwards' })
    if (!calm.matches) {
      trembling = shake.animate(Array.from({ length: 41 }, (_, i) => ({ transform: `translate(${(i % 2 ? 1 : -1) * i / 5}px,${(i % 3 - 1) * i / 9}px) rotate(${(i % 2 ? 1 : -1) * i / 16}deg)` })), { duration: ms })
    }
    buzz(Array.from({ length: Math.ceil(ms / 200) }, () => [30, 170]).flat())
    running.onfinish = () => { running.cancel(); trembling?.cancel(); running = trembling = null; done() }
  }
  button.addEventListener('pointerdown', e => { if (e.button === 0) start() })
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'blur', 'keyup']) button.addEventListener(type, stop)
  button.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) start() } })
  button.addEventListener('contextmenu', e => e.preventDefault())
  // Skärmläsare skickar ett klick utan pekare och kan inte hålla in
  button.addEventListener('click', e => { if (e.detail === 0 && !running) done() })
  return stop
}
/** Delar siffran i två halvor som faller isär. */
export async function shatter(el) {
  buzz([200, 60, 300])
  if (calm.matches) return
  const cut = [['0 0,62% 0,40% 45%,58% 60%,36% 100%,0 100%', -1], ['62% 0,100% 0,100% 100%,36% 100%,58% 60%,40% 45%', 1]]
  const text = el.textContent
  el.replaceChildren(...cut.map(([shape]) => {
    const half = document.createElement('span')
    half.textContent = text
    half.style.clipPath = `polygon(${shape})`
    return half
  }))
  await Promise.all([...el.children].map((half, i) => half.animate([
    { transform: 'none', opacity: 1 }, { transform: `translate(${cut[i][1] * 14}px,0) rotate(${cut[i][1] * 7}deg)`, opacity: 1, offset: .35, easing: 'ease-in' },
    { transform: `translate(${cut[i][1] * 50}px,170px) rotate(${cut[i][1] * 50}deg)`, opacity: 0 },
  ], { duration: 1000, easing: 'ease-out', fill: 'forwards' }).finished))
}
