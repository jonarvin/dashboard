import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { files, source, version } from '../scripts/version.js'

test('offline-versionen är aktuell (kör annars npm run version)', () => {
  assert.equal(source().match(/VERSION = '(.*)'/)[1], version())
})
test('alla moduler finns med offline', () => {
  const js = readdirSync(new URL('../docs/', import.meta.url)).filter(f => f.endsWith('.js') && f !== 'sw.js')
  assert.deepEqual(js.filter(f => !files().includes(f)), [])
})
