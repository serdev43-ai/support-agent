import { config } from '../config.ts'
import { rows } from '../db.ts'
import { embed, toVector } from './embed.ts'
import { terms, type Lang } from './text.ts'

export type Hit = {
  id: number
  title: string
  heading: string
  content: string
  /** Page that the customer opens to check the answer. */
  url: string
  slug: string
  /** 0..1: closeness of meaning together with the share of common words. */
  score: number
}

// Calibrated on eval/search.json, see "npm run eval:search". Below this the found text is probably about something else.
export const CONFIDENT = 0.36

type Found = Omit<Hit, 'url' | 'score'> & { url: string | null; anchor: string; cosine: number; terms: string[] }

/** Cosine of this model is between about 0.76 and 0.92 even for unrelated texts, so it is stretched to 0..1. */
const stretch = (cosine: number) => Math.min(1, Math.max(0, (cosine - 0.76) / 0.14))

/** Punctuation, capital letters, order numbers and emails say nothing about the topic but move the vector. */
const topic = (query: string) =>
  query.toLowerCase().replace(/\S+@\S+|\bsv-?\s?\d+/g, ' ').replace(/[?!.…]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()

export async function search(question: string, lang: Lang, limit = 4): Promise<Hit[]> {
  const query = topic(question)
  const words = terms(query)
  const vector = toVector(await embed('query', query))
  const scope = `NOT c.quarantined AND (d.lang = $2 OR NOT EXISTS (SELECT 1 FROM documents WHERE lang = $2))`
  const columns = `c.id, d.title, d.slug, d.url, c.heading, c.anchor, c.content, tsvector_to_array(c.terms) AS terms, 1 - (c.embedding <=> $1::vector) AS cosine`
  const [byMeaning, byWords, [total], frequency] = await Promise.all([
    rows<Found>(
      `SELECT ${columns} FROM chunks c JOIN documents d ON d.id = c.document_id WHERE ${scope}
       ORDER BY c.embedding <=> $1::vector LIMIT 20`,
      [vector, lang],
    ),
    rows<Found>(
      `SELECT ${columns} FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE ${scope} AND c.terms @@ array_to_string(ARRAY(SELECT quote_literal(t) FROM unnest($3::text[]) t), ' | ')::tsquery
       ORDER BY cardinality(ARRAY(SELECT unnest(tsvector_to_array(c.terms)) INTERSECT SELECT unnest($3::text[]))) DESC LIMIT 20`,
      [vector, lang, words],
    ),
    rows<{ count: number }>('SELECT count(*) AS count FROM chunks'),
    rows<{ word: string; count: number }>(
      `SELECT t AS word, (SELECT count(*) FROM chunks WHERE terms @@ quote_literal(t)::tsquery) AS count FROM unnest($1::text[]) t`,
      [words],
    ),
  ])
  // A rare word says more about the topic than a frequent one.
  const weight = new Map(frequency.map(({ word, count }) => [word, Math.log(1 + (total!.count + 1) / (count + 0.5))]))
  const all = words.reduce((sum, word) => sum + weight.get(word)!, 0)

  const found = new Map([...byMeaning, ...byWords].map((hit) => [hit.id, hit]))
  return [...found.values()]
    .map(({ cosine, terms: own, anchor, url, ...hit }) => {
      const common = words.filter((word) => own.includes(word)).reduce((sum, word) => sum + weight.get(word)!, 0)
      return {
        ...hit,
        url: url ?? `${config.publicUrl}/help/${encodeURIComponent(hit.slug)}#${anchor}`,
        score: 0.65 * stretch(cosine) + 0.35 * (all ? common / all : 0),
      }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}
