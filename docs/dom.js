// Skapar element. Text blir alltid text, aldrig HTML.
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
