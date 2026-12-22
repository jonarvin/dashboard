// Tar bara emot påminnelser. Ingen cache: hälsodata ska inte ligga kvar i webbläsaren.
self.addEventListener('push', e => {
  const d = e.data?.json() ?? {}
  e.waitUntil(self.registration.showNotification(d.title || 'Påminnelse', { body: d.body, tag: d.tag, icon: '/icon-512.png' }))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(([c]) => (c ? c.focus() : self.clients.openWindow('/#idag'))))
})
