// Räknar fram versionen ur filernas innehåll och skriver in den i docs/sw.js. Kör före varje publicering.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const docs = new URL('../docs/', import.meta.url)
const sha = data => createHash('sha256').update(data).digest('hex')
export const source = () => readFileSync(new URL('sw.js', docs), 'utf8')
export const files = () => [...source().match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1])
export const version = () => sha(files().map(f => sha(readFileSync(new URL(f === './' ? 'index.html' : f, docs)))).join('')).slice(0, 16)

if (process.argv[1] === new URL(import.meta.url).pathname) {
  writeFileSync(new URL('sw.js', docs), source().replace(/const VERSION = '.*'/, `const VERSION = '${version()}'`))
  console.log(version())
}
