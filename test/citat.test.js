import test from 'node:test'
import assert from 'node:assert/strict'
import { COUNT, quoteFor } from '../docs/citat.js'
import { addDays } from '../docs/logic.js'

test('citat: nytt varje dag, alla visas innan något kommer igen', () => {
  const days = Array.from({ length: COUNT }, (_, i) => quoteFor(addDays('2026-12-20', i)))
  assert.equal(new Set(days.map(q => q.text)).size, COUNT)
  assert.deepEqual(quoteFor('2027-03-01'), quoteFor(addDays('2027-03-01', COUNT)))
  for (const q of days) assert.ok(q.name && q.source && q.about && q.text.length > 20 && !/\s$|  /.test(q.text), q.text)
})
