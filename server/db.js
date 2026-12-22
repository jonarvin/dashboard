import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, chmodSync } from 'node:fs'
import { join } from 'node:path'

export function openDb(dir) {
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = dir === ':memory:' ? dir : join(dir, 'dashboard.db')
  const db = new DatabaseSync(file)
  // Filen innehåller hälsodata och åtkomstnycklar
  if (file !== ':memory:') chmodSync(file, 0o600)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
      due_date TEXT, due_time TEXT, repeat TEXT NOT NULL DEFAULT '', anchor INTEGER,
      done_at INTEGER, notified TEXT, created_at INTEGER NOT NULL,
      -- En avbockad förekomst av en återkommande uppgift pekar på originalet
      parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS habits (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, target REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT '', per_week INTEGER NOT NULL DEFAULT 7, start_date TEXT NOT NULL,
      remind_at TEXT, reminded TEXT, archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS habit_logs (
      habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
      date TEXT NOT NULL, value REAL NOT NULL, PRIMARY KEY (habit_id, date)
    );
    CREATE TABLE IF NOT EXISTS health (
      source TEXT NOT NULL, metric TEXT NOT NULL, date TEXT NOT NULL, value REAL NOT NULL,
      PRIMARY KEY (source, metric, date)
    );
    CREATE TABLE IF NOT EXISTS workouts (
      source TEXT NOT NULL, id TEXT NOT NULL, date TEXT NOT NULL, json TEXT NOT NULL,
      PRIMARY KEY (source, id)
    );
    CREATE TABLE IF NOT EXISTS exercise_names (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, json TEXT NOT NULL);
  `)
  const q = new Map()
  const prep = sql => q.get(sql) ?? q.set(sql, db.prepare(sql)).get(sql)
  const api = {
    all: (sql, ...a) => prep(sql).all(...a),
    get: (sql, ...a) => prep(sql).get(...a),
    run: (sql, ...a) => prep(sql).run(...a),
    kv: key => { const r = api.get('SELECT value FROM kv WHERE key = ?', key); return r ? JSON.parse(r.value) : null },
    setKv: (key, value) => value == null
      ? api.run('DELETE FROM kv WHERE key = ?', key)
      : api.run('INSERT INTO kv VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value)),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE')
      try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
    },
    close: () => db.close(),
  }
  return api
}
