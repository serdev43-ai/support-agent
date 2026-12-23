import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { looksLikeInjection, visible } from '../agent/guard.ts'
import { config } from '../config.ts'
import { row, rows, transaction } from '../db.ts'
import { embed, toVector } from './embed.ts'
import { DocumentError, parseFile, type Parsed, type Section } from './parse.ts'
import { detectLang, terms, type Lang } from './text.ts'

const CHUNK = 900

export type Chunk = { heading: string; content: string }

/** One section is one chunk. A long section is divided between paragraphs, a long paragraph between sentences. */
export function toChunks(sections: Section[]): Chunk[] {
  return sections.flatMap(({ heading, blocks }) => {
    const pieces = blocks.flatMap((block) => (block.length <= CHUNK ? [block] : splitLong(block)))
    const chunks: Chunk[] = []
    for (const piece of pieces) {
      const last = chunks.at(-1)
      if (last && last.content.length + piece.length + 2 <= CHUNK) last.content += `\n\n${piece}`
      else chunks.push({ heading, content: piece })
    }
    return chunks
  })
}

function splitLong(block: string) {
  const parts: string[] = []
  for (const sentence of block.match(/[^.!?\n]+[.!?]*[\s\n]*/g) ?? [block]) {
    // A "sentence" longer than a chunk is a table or a broken file: cut it by length.
    for (let start = 0; start < sentence.length; start += CHUNK) {
      const piece = sentence.slice(start, start + CHUNK)
      if (parts.length && parts.at(-1)!.length + piece.length <= CHUNK) parts[parts.length - 1] += piece
      else parts.push(piece)
    }
  }
  return parts.map((part) => part.trim()).filter(Boolean)
}

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/\.[a-z]+$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'document'

export type Ingested = { slug: string; title: string; chunks: number; quarantined: number; changed: boolean }

export async function ingest(
  document: Parsed & { kind: string },
  { name, lang, url = null }: { name: string; lang?: Lang; url?: string | null },
): Promise<Ingested> {
  const chunks = toChunks(document.sections).map((chunk) => ({ heading: visible(chunk.heading), content: visible(chunk.content) }))
  if (chunks.length > 500) throw new DocumentError('The document is too long: divide it into parts')
  const title = visible(document.title).slice(0, 200)
  const language = lang ?? detectLang(chunks.map((chunk) => chunk.content).join(' ')) ?? 'uk'
  const slug = `${slugify(name)}-${language}`
  const hash = createHash('sha256').update(JSON.stringify([title, url, chunks])).digest('hex')
  const same = await row<{ chunks: number; quarantined: number }>(
    `SELECT count(*) AS chunks, count(*) FILTER (WHERE c.quarantined) AS quarantined
     FROM documents d JOIN chunks c ON c.document_id = d.id WHERE d.slug = $1 AND d.hash = $2 GROUP BY d.id`,
    [slug, hash],
  )
  // The same file again: nothing to calculate, and approvals stay.
  if (same) return { slug, title, ...same, changed: false }

  const prepared: (Chunk & { vector: string; quarantined: boolean })[] = []
  for (const chunk of chunks) {
    const text = `${title}. ${chunk.heading}. ${chunk.content}`
    prepared.push({ ...chunk, vector: toVector(await embed('passage', text)), quarantined: looksLikeInjection(text) })
  }
  await transaction(async (db) => {
    const saved = await row<{ id: number }>(
      `INSERT INTO documents (slug, title, lang, kind, url, hash) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (slug) DO UPDATE SET title = $2, lang = $3, kind = $4, url = $5, hash = $6, updated_at = now()
       RETURNING id`,
      [slug, title, language, document.kind, url, hash],
      db,
    )
    await rows('DELETE FROM chunks WHERE document_id = $1', [saved!.id], db)
    for (const [position, chunk] of prepared.entries()) {
      await rows(
        `INSERT INTO chunks (document_id, position, heading, anchor, content, embedding, terms, quarantined)
         VALUES ($1, $2, $3, $4, $5, $6, array_to_tsvector($7), $8)`,
        [
          saved!.id, position, chunk.heading, `s${position + 1}`, chunk.content, chunk.vector,
          terms(`${title} ${chunk.heading} ${chunk.content}`), chunk.quarantined,
        ],
        db,
      )
    }
  })
  return { slug, title, chunks: chunks.length, quarantined: prepared.filter((chunk) => chunk.quarantined).length, changed: true }
}

/** Loads kb/uk and kb/en. */
export async function ingestFolder(folder = config.kbDir) {
  const results: Ingested[] = []
  for (const lang of ['uk', 'en'] as const) {
    for (const name of (await readdir(join(folder, lang))).sort()) {
      if (name.startsWith('.')) continue
      results.push(await ingest(await parseFile(name, await readFile(join(folder, lang, name))), { name, lang }))
    }
  }
  return results
}

const MAX_PAGE = 2_000_000

/** Only hosts listed by the owner of the server: otherwise a link could reach the internal network. */
export async function ingestUrl(link: string, fetcher: typeof fetch = fetch) {
  const url = URL.canParse(link) ? new URL(link) : undefined
  if (!url || url.protocol !== 'https:' || url.port || url.username) throw new DocumentError('Enter a link that starts with https://')
  if (!config.importHosts.includes(url.hostname)) {
    throw new DocumentError(`${url.hostname} is not in KB_IMPORT_HOSTS. Add it to .env or upload the page as a file`)
  }
  url.hash = ''
  let page: string
  try {
    // A redirect could lead to a host that is not in the list.
    const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`status ${response.status}`)
    if (!/text\/html/.test(response.headers.get('content-type') ?? '')) throw new Error('not an HTML page')
    page = await response.text()
  } catch (error) {
    throw new DocumentError(`The page did not open: ${(error as Error).message}`)
  }
  if (page.length > MAX_PAGE) throw new DocumentError('The page is too large')
  return ingest(await parseFile('page.html', new TextEncoder().encode(page)), {
    name: `${url.hostname}${url.pathname}`.replaceAll('.', '-'),
    url: url.href,
  })
}
