import * as webpush from 'web-push'
import { dayOf, timeOf } from './logic.js'

export function vapid(db) {
  let keys = db.kv('vapid')
  if (!keys) db.setKv('vapid', keys = webpush.generateVAPIDKeys())
  return keys
}

/** Skickar till alla enheter. Ger antalet som tog emot. */
export async function sendAll(db, payload, publicUrl) {
  const { publicKey, privateKey } = vapid(db)
  const subject = publicUrl.startsWith('https:') ? publicUrl : 'mailto:dashboard@example.com'
  const results = await Promise.all(db.all('SELECT * FROM push_subs').map(async s => {
    try {
      await webpush.sendNotification(JSON.parse(s.json), JSON.stringify(payload), {
        vapidDetails: { subject, publicKey, privateKey }, TTL: 12 * 3600, urgency: 'high', timeout: 10_000,
      })
      return true
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) db.run('DELETE FROM push_subs WHERE endpoint = ?', s.endpoint)
      else console.error('Push misslyckades:', e.statusCode || e.message)
      return false
    }
  }))
  return results.filter(Boolean).length
}

/** Påminnelser som ska ut nu. De som är äldre än 12 timmar hoppas över. */
export function dueReminders(db, now) {
  const today = dayOf(now), time = timeOf(now), out = []
  for (const t of db.all('SELECT * FROM tasks WHERE done_at IS NULL AND due_date IS NOT NULL AND due_time IS NOT NULL AND due_date <= ?', today)) {
    const at = `${t.due_date} ${t.due_time}`
    const age = now - new Date(`${t.due_date}T${t.due_time}:00`)
    if (t.notified === at || age < 0 || age > 12 * 3600e3) continue
    out.push({ payload: { title: t.title, body: t.notes || `Påminnelse ${t.due_time}`, tag: `task-${t.id}` },
      mark: () => db.run('UPDATE tasks SET notified = ? WHERE id = ?', at, t.id) })
  }
  const habits = db.all(`SELECT h.* FROM habits h LEFT JOIN habit_logs l ON l.habit_id = h.id AND l.date = ?
    WHERE h.archived = 0 AND h.kind = 'do' AND h.remind_at <= ? AND h.reminded IS NOT ? AND coalesce(l.value, 0) < h.target`, today, time, today)
  for (const h of habits) {
    out.push({ payload: { title: h.name, body: 'Inte avbockad i dag än.', tag: `habit-${h.id}` },
      mark: () => db.run('UPDATE habits SET reminded = ? WHERE id = ?', today, h.id) })
  }
  return out
}

export async function tick(db, publicUrl, now = new Date(), send = sendAll) {
  for (const r of dueReminders(db, now)) if (await send(db, r.payload, publicUrl) > 0) r.mark()
}
