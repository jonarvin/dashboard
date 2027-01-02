// Sömntrenden: prickar för det uppmätta och en linje för snittet. Skalan börjar inte på noll, därför prickar och inte staplar.
import { s } from './dom.js'

/** points: [{value, line, tick}] i minuter, null där inget finns. picked: index eller null. */
export function drawTrend(svg, points, picked) {
  const W = svg.clientWidth, H = svg.clientHeight
  if (!W || !H) return
  const known = points.flatMap(p => [p.value, p.line]).filter(v => v != null).map(v => v / 60)
  let lo = Math.floor(Math.min(...known)), hi = Math.ceil(Math.max(...known))
  while (hi - lo < 3) { if (lo > 0) lo--; if (hi - lo < 3) hi++ }
  const step = Math.ceil((hi - lo) / 5), left = 38, right = 8, top = 12, bottom = 26
  hi = lo + Math.ceil((hi - lo) / step) * step
  const band = (W - left - right) / points.length
  const x = i => left + band * (i + .5), y = min => H - bottom - (min / 60 - lo) / (hi - lo) * (H - top - bottom)
  svg.geo = { left, band }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  const out = []
  for (let v = lo; v <= hi; v += step) {
    out.push(s('line', { class: 'grid', x1: left, x2: W - right, y1: y(v * 60), y2: y(v * 60) }), s('text', { x: left - 8, y: y(v * 60) + 4, 'text-anchor': 'end' }, `${v} h`))
  }
  // Glesa ut datumen så att de aldrig krockar
  const every = Math.ceil(points.length / Math.max(1, Math.floor((W - left) / 64)))
  points.forEach((p, i) => {
    if ((points.length - 1 - i) % every) return
    const end = x(i) > W - 26
    out.push(s('text', { x: end ? W : x(i), y: H - 6, 'text-anchor': end ? 'end' : 'middle' }, p.tick))
  })
  if (picked != null) out.push(s('line', { class: 'cross', x1: x(picked), x2: x(picked), y1: top, y2: H - bottom }))
  const weekly = points.some(p => p.value !== p.line)
  points.forEach((p, i) => { if (weekly && p.value != null) out.push(s('circle', { class: 'night', cx: x(i), cy: y(p.value), r: 4 })) })
  const d = points.map((p, i) => (p.line == null ? '' : `${points[i - 1]?.line == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.line).toFixed(1)}`)).join('')
  if (d) out.push(s('path', { class: 'mean', d }))
  points.forEach((p, i) => { if (p.value != null && (!weekly || i === picked)) out.push(s('circle', { class: 'dot', cx: x(i), cy: y(p.value), r: i === picked ? 6 : 4 })) })
  svg.replaceChildren(...out)
}
