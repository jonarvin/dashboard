// Gör att sidan öppnas utan täckning. Hela versionen hämtas och kontrolleras innan den tas i bruk,
// så att gamla och nya filer aldrig blandas. VERSION sätts av `npm run version`.
const VERSION = '1b8f2817d1e3ca41'
const FILES = ['./', 'app.js', 'chart.js', 'citat.js', 'fx.js', 'google.js', 'logic.js', 'model.js', 'store.js', 'style.css',
  'manifest.webmanifest', 'icon-180.png', 'icon-512.png', 'fonts/hanken-grotesk.woff2', 'fonts/patrick-hand.woff2']
const PREFIX = 'dashboard-'

const sha = async data => new Uint8Array(await crypto.subtle.digest('SHA-256', data))
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')

self.addEventListener('install', e => e.waitUntil((async () => {
  const files = await Promise.all(FILES.map(async f => {
    const res = await fetch(f, { cache: 'reload' })
    if (!res.ok) throw new Error(`${f}: ${res.status}`)
    return [f, res]
  }))
  const sums = await Promise.all(files.map(async ([, res]) => hex(await sha(await res.clone().arrayBuffer()))))
  if (hex(await sha(new TextEncoder().encode(sums.join('')))).slice(0, 16) !== VERSION) throw new Error('Versionen är inte färdigpublicerad än')
  const cache = await caches.open(PREFIX + VERSION)
  await Promise.all(files.map(([f, res]) => cache.put(f, res)))
  await self.skipWaiting()
})()))

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== PREFIX + VERSION) await caches.delete(k)
  await self.clients.claim()
})()))

self.addEventListener('fetch', e => {
  const { request } = e
  // Google och GitHub går alltid direkt till nätet
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  e.respondWith((async () => {
    const cache = await caches.open(PREFIX + VERSION)
    return (await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true })) ?? fetch(request)
  })())
})
