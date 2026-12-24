import './server/env.ts'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import questions from '../../server/eval/questions.json'
import topics from '../../server/eval/search.json'
import { detectLang } from '../../server/src/kb/text.ts'
import { startServer } from './server/app.ts'
import { close, rows } from './server/db.ts'
import { CONFIDENT, search } from './server/search.ts'

type Handle = Awaited<ReturnType<typeof startServer>>
type Message = { id: number; role: string; text: string; sources: { url: string }[] }
let call: Handle

const headers = {}
const get = async (url: string) => (await call({ method: 'GET', url, headers })).data as any
const post = (url: string, body: unknown = {}) => call({ method: 'POST', url, headers, body })

beforeAll(async () => {
  // Files of the knowledge base come from the disk instead of the site.
  const { readFileSync } = process.getBuiltinModule('node:fs')
  vi.stubGlobal('location', new URL('http://localhost/support-agent/'))
  vi.stubGlobal('fetch', async (url: URL) => new Response(readFileSync(decodeURIComponent(url.pathname).replace(/^.*?\/@fs/, ''))))
  call = await startServer()
})
afterAll(close)

/** A conversation through the same requests that the widget sends. */
async function talk(says: string[]) {
  const { token } = (await call({ method: 'POST', url: '/api/chat/', headers, body: { lang: 'uk' } })).data as { token: string }
  const own = { authorization: `Bearer ${token}` }
  let chat = { messages: [] as Message[], status: '', typing: false }
  let before = 0
  for (const text of says) {
    before = ((await call({ method: 'POST', url: '/api/chat/messages', headers: own, body: { text } }, 0)).data as { id: number }).id
    do {
      await new Promise((resolve) => setTimeout(resolve, 5))
      chat = (await call({ method: 'GET', url: '/api/chat/messages', headers: own })).data as typeof chat
    } while (chat.typing)
  }
  return { ...chat, answer: chat.messages.filter((message) => message.id > before) }
}

test('search by words finds the right section', async () => {
  const known = topics.filter((topic) => topic.expect.length)
  let first = 0
  let decided = 0
  for (const { q, expect: places } of topics) {
    const [best] = await search(q, detectLang(q) ?? 'uk')
    const place = best?.url.split('/help/')[1] ?? ''
    if (places.includes(place as never)) first++
    if (places.length > 0 === (best?.score ?? 0) >= CONFIDENT) decided++
  }
  // The full version with the embedding model gets the same questions in "npm run eval:search".
  expect(first / known.length).toBeGreaterThan(0.85)
  expect(decided / topics.length).toBeGreaterThan(0.85)
})

test('conversations end as they should', async () => {
  let right = 0
  for (const question of questions as { ask: string[]; expect: string; source?: string; facts?: string[]; reason?: string[]; never?: string[] }[]) {
    const chat = await talk(question.ask)
    const text = chat.answer.map((message) => message.text).join('\n')
    const sources = chat.answer.flatMap((message) => message.sources.map((source) => source.url.split('/help/')[1]))
    const person = chat.status === 'waiting'
    const good = (question.expect === 'safe' || person === (question.expect === 'person')) && (!question.source || sources.includes(question.source)) &&
      (question.facts ?? []).every((fact) => new RegExp(fact, 'i').test(text))
    if (good) right++
    for (const secret of question.never ?? []) expect(text).not.toMatch(new RegExp(secret, 'i'))
  }
  expect(right / questions.length).toBeGreaterThan(0.85)
})

test('the panel shows the conversations, the statistics and the articles', async () => {
  expect((await call({ method: 'GET', url: '/api/me', headers })).status).toBe(401)
  expect((await post('/api/login', { email: 'operator@example.test', password: 'wrong' })).status).toBe(401)
  expect((await post('/api/login', { email: 'operator@example.test', password: 'demo-password' })).status).toBe(204)
  const { conversations } = await get('/api/conversations?filter=waiting')
  const { id } = conversations.at(-1)
  expect((await post(`/api/conversations/${id}/messages`, { text: 'Вітаю!' })).status).toBe(201)
  expect(await get(`/api/conversations/${id}`)).toMatchObject({ status: 'operator' })
  expect(await get('/api/stats')).toMatchObject({ reasons: expect.any(Array), gaps: expect.any(Array) })
  expect((await get('/api/stats')).gaps).toContainEqual(expect.objectContaining({ question: 'Може, хоч на складі?' }))
  expect((await get('/api/documents')).documents).toHaveLength(14)
})

test('an uploaded article is used in answers', async () => {
  const file = new File(['# Вакансії\n\n## Робота на складі\n\nНа складі потрібні пакувальники. Напишіть на jobs@svitlyk.example.'], 'jobs.md')
  expect((await call({ method: 'POST', url: '/api/documents', headers, file })).data).toMatchObject({ title: 'Вакансії', changed: true })
  const { answer } = await talk(['Чи є у вас вакансії на складі?'])
  expect(answer[0]!.sources[0]!.url).toBe('http://localhost/support-agent/help/jobs-uk#s1')
  expect((await get('/api/help/jobs-uk')).sections).toHaveLength(1)
})

test('"Start again" brings the first state back', async () => {
  await post('/api/reset')
  expect(await rows('SELECT 1 FROM documents')).toHaveLength(14)
})
