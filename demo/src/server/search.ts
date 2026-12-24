import { config } from '../../../server/src/config.ts'
import type { Lang } from '../../../server/src/kb/text.ts'
import { rows } from './db.ts'
import { meanings } from './words.ts'

export type Hit = { id: number; title: string; heading: string; content: string; url: string; slug: string; score: number }

/** Checked on server/eval/search.json by src/demo.test.ts. */
export const CONFIDENT = 0.36
const UNKNOWN = 2

type Found = Omit<Hit, 'url' | 'score'> & { url: string | null; anchor: string }

/** The full version compares meanings with an embedding model, see server/src/kb/search.ts. Here only words and their synonyms are left. */
export async function search(question: string, lang: Lang, limit = 4): Promise<Hit[]> {
  const asked = meanings(question.replace(/\S+@\S+|\bsv-?\s?\d+/gi, ' '))
  const found = await rows<Found>(
    `SELECT c.id, d.title, d.slug, d.url, c.heading, c.anchor, c.content FROM chunks c JOIN documents d ON d.id = c.document_id
     WHERE NOT c.quarantined AND (d.lang = $1 OR NOT EXISTS (SELECT 1 FROM documents WHERE lang = $1)) ORDER BY c.id`,
    [lang],
  )
  const chunks = found.map((hit) => ({ hit, heading: meanings(hit.heading), all: meanings(`${hit.title} ${hit.heading} ${hit.content}`) }))
  // A rare word says more about the topic than a frequent one. A word that is nowhere can be a name or a typo.
  const weight = new Map(asked.map((word) => {
    const count = chunks.filter((chunk) => chunk.all.includes(word)).length
    return [word, count ? Math.log(1 + (chunks.length + 1) / (count + 0.5)) : UNKNOWN]
  }))
  const total = asked.reduce((sum, word) => sum + weight.get(word)!, 0)
  return chunks
    .map(({ hit: { anchor, url, ...hit }, heading, all }) => {
      const sum = (words: string[]) => asked.filter((word) => words.includes(word)).reduce((result, word) => result + weight.get(word)!, 0)
      return { ...hit, url: url ?? `${config.publicUrl}/help/${encodeURIComponent(hit.slug)}#${anchor}`, score: total ? (0.7 * sum(all) + 0.3 * sum(heading)) / total : 0 }
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}
