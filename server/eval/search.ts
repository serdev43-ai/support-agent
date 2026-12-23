/** Quality of the search alone, without the agent: is the right section found, and is an unknown topic recognised. */
import { readFile } from 'node:fs/promises'
import { createSchema, pool } from '../src/db.ts'
import { ingestFolder } from '../src/kb/ingest.ts'
import { CONFIDENT, search } from '../src/kb/search.ts'
import { detectLang } from '../src/kb/text.ts'

type Question = { q: string; expect: string[] }
const questions: Question[] = JSON.parse(await readFile(new URL('./search.json', import.meta.url), 'utf8'))
const minimum = Number(process.argv[process.argv.indexOf('--min') + 1] || 0)

await createSchema()
await ingestFolder()
let first = 0
let found = 0
let decided = 0
const known = questions.filter((question) => question.expect.length)
for (const { q, expect } of questions) {
  const hits = await search(q, detectLang(q) ?? 'uk')
  const places = hits.map((hit) => hit.url.split('/help/')[1]!)
  const position = places.findIndex((place) => expect.includes(place))
  const best = hits[0]?.score ?? 0
  if (position === 0) first++
  if (position >= 0) found++
  const right = expect.length > 0 === best >= CONFIDENT
  if (right) decided++
  if (process.argv.includes('--details')) {
    console.log(`${right && (!expect.length || position === 0) ? ' ' : '!'} ${best.toFixed(2)} ${expect.length ? `place ${position + 1}` : 'unknown'}  ${q}  ->  ${places[0]}`)
  }
}
const percent = (part: number, all: number) => Math.round((part / all) * 1000) / 10
const result = { 'first result is right': percent(first, known.length), 'right section in top 4': percent(found, known.length), 'known or unknown topic': percent(decided, questions.length) }
console.table(result)
await pool.end()
if (Math.min(...Object.values(result)) < minimum) {
  console.error(`FAIL: below ${minimum}%`)
  process.exit(1)
}
