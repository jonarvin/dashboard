// Små SVG-diagram: staplar eller linje, en serie, med tooltip, tangentbord och tabellvy.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'class') el.className = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  el.append(...kids.flat().filter(x => x != null && x !== false))
  return el
}
export const s = (tag, props, text) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v)
  if (text != null) el.textContent = text
  return el
}

function ticks(lo, hi) {
  const raw = (hi - lo) / 3 || 1, p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find(m => m * p >= raw) * p
  const out = []
  for (let v = Math.floor(lo / step) * step; v < hi + step * .999; v += step) out.push(Math.round(v * 1000) / 1000)
  return out
}

/** points: [{label, tick, value|null}], opts: {type, fmt, axis, goal, goalLabel, name} */
export function chart(points, { type = 'bar', fmt = String, axis = fmt, goal, goalLabel, name }) {
  const svg = s('svg', { role: 'img', tabindex: 0, 'aria-label': `${name}. Bläddra med piltangenterna, eller öppna tabellen under.` })
  const tip = document.getElementById('tip')
  const known = points.map((p, i) => i).filter(i => points[i].value != null)
  const values = known.map(i => points[i].value)
  let active = -1, geo

  function draw() {
    const W = svg.clientWidth, H = svg.clientHeight
    if (!W || !H) return
    const lo = type === 'bar' ? 0 : Math.min(...values), hi = Math.max(...values, goal ?? -Infinity)
    const ys = ticks(lo, hi === lo ? lo + 1 : hi)
    const left = Math.max(...ys.map(v => axis(v).length)) * 7.5 + 10, right = 10, top = 22, bottom = 26
    const y = v => H - bottom - (v - ys[0]) / (ys.at(-1) - ys[0]) * (H - top - bottom)
    const band = (W - left - right) / points.length
    const x = i => left + band * (i + .5)
    geo = { x, y, band, left }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
    svg.replaceChildren()
    for (const v of ys) {
      svg.append(s('line', { x1: left, x2: W - right, y1: y(v), y2: y(v), stroke: v === ys[0] ? 'var(--axis)' : 'var(--line)' }),
        s('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, axis(v)))
    }
    // Glesa ut datumen så att de aldrig krockar
    const every = Math.ceil(points.length / Math.max(1, Math.floor((W - left) / 64)))
    points.forEach((p, i) => {
      if ((points.length - 1 - i) % every) return
      const cx = x(i)
      const anchor = cx > W - 26 ? 'end' : 'middle'
      svg.append(s('text', { x: anchor === 'end' ? W : cx, y: H - 6, 'text-anchor': anchor }, p.tick))
    })
    if (type === 'bar') {
      const w = Math.max(1, Math.min(24, band - 2))
      for (const i of known) {
        const py = y(points[i].value), base = y(0), r = Math.min(4, w / 2, base - py)
        if (base - py <= 0) continue
        svg.append(s('path', { d: `M${x(i) - w / 2},${base}V${py + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${base}z`, fill: 'var(--series)', opacity: active < 0 || active === i ? 1 : .45 }))
      }
    } else {
      svg.append(s('polyline', { points: known.map(i => `${x(i)},${y(points[i].value)}`).join(' '), fill: 'none', stroke: 'var(--series)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }))
      if (active >= 0) svg.append(s('line', { x1: x(active), x2: x(active), y1: top, y2: H - bottom, stroke: 'var(--axis)' }))
      const i = active >= 0 ? active : known.at(-1)
      svg.append(s('circle', { cx: x(i), cy: y(points[i].value), r: 5, fill: 'var(--series)', stroke: 'var(--surface)', 'stroke-width': 2 }))
      if (active < 0) svg.append(s('text', { class: 'val halo', x: Math.min(x(i), W - 4), y: Math.max(14, y(points[i].value) - 12), 'text-anchor': 'end' }, fmt(points[i].value)))
    }
    if (goal != null) {
      svg.append(s('line', { x1: left, x2: W - right, y1: y(goal), y2: y(goal), stroke: 'var(--ink2)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }),
        s('text', { x: left + 4, y: y(goal) - 6, class: 'halo' }, goalLabel))
    }
  }
  function show(i) {
    active = i
    draw()
    if (i < 0) { tip.hidden = true; return }
    tip.replaceChildren(h('b', {}, fmt(points[i].value)), points[i].label)
    tip.hidden = false
    const box = svg.getBoundingClientRect(), tw = tip.offsetWidth
    tip.style.left = Math.max(8, Math.min(innerWidth - tw - 8, box.left + geo.x(i) - tw / 2)) + 'px'
    tip.style.top = Math.max(8, box.top + geo.y(points[i].value) - tip.offsetHeight - 12) + 'px'
  }
  svg.addEventListener('pointermove', e => {
    if (!geo) return
    const at = (e.clientX - svg.getBoundingClientRect().left - geo.left) / geo.band - .5
    const i = known.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a))
    if (i !== active) show(i)
  })
  svg.addEventListener('pointerleave', () => show(-1))
  svg.addEventListener('blur', () => show(-1))
  svg.addEventListener('keydown', e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!d) return
    e.preventDefault()
    const at = known.indexOf(active)
    show(known[at < 0 ? known.length - 1 : Math.max(0, Math.min(known.length - 1, at + d))])
  })
  const ro = new ResizeObserver(draw)
  ro.observe(svg)
  const table = h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'När'), h('th', {}, name))),
    h('tbody', {}, known.toReversed().map(i => h('tr', {}, h('td', {}, points[i].label), h('td', {}, fmt(points[i].value))))))
  return [h('div', { class: 'chart' }, svg), h('details', {}, h('summary', {}, 'Visa som tabell'), h('div', { class: 'tablewrap' }, table))]
}
