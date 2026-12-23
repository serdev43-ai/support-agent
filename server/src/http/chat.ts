import cors from '@fastify/cors'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { rate, receive, requestPerson } from '../agent/engine.ts'
import { MAX_MESSAGE, visible } from '../agent/guard.ts'
import type { Brain } from '../agent/types.ts'
import { hashToken, newToken } from '../auth.ts'
import { config } from '../config.ts'
import { row, rows } from '../db.ts'
import { detectLang, isLang } from '../kb/text.ts'
import { HttpError, input } from './errors.ts'

const token = (request: FastifyRequest) => request.headers.authorization?.replace(/^Bearer /, '') ?? ''

type Chat = { id: string; status: string; needs_reply: boolean }

async function chatOf(request: FastifyRequest): Promise<Chat> {
  const chat = token(request)
    ? await row<Chat>(`SELECT id, status, needs_reply FROM conversations WHERE channel = 'web' AND external_id = $1`, [hashToken(token(request))])
    : undefined
  if (!chat) throw new HttpError(401, 'Unknown conversation')
  return chat
}

/** Used by the widget. The browser keeps a random token, and the token opens only its own conversation. */
export function chatRoutes(brain: Brain) {
  return async (app: FastifyInstance) => {
    await app.register(cors, { origin: config.widgetOrigins, methods: ['GET', 'POST'], allowedHeaders: ['authorization', 'content-type'], maxAge: 3600 })
    const perToken = { keyGenerator: (request: FastifyRequest) => hashToken(token(request)) }

    app.post('/', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
      const { lang } = input(z.object({ lang: z.string().optional() }), request.body)
      const secret = newToken()
      await rows(`INSERT INTO conversations (channel, external_id, lang) VALUES ('web', $1, $2)`, [hashToken(secret), isLang(lang) ? lang : 'uk'])
      return reply.code(201).send({ token: secret })
    })

    app.get('/messages', { config: { rateLimit: { max: 120, timeWindow: '1 minute', ...perToken } } }, async (request) => {
      const { after } = input(z.object({ after: z.coerce.number().int().min(0).default(0) }), request.query)
      const chat = await chatOf(request)
      const messages = await rows(
        `SELECT id, role, text, sources, rating, created_at AS at FROM messages WHERE conversation_id = $1 AND id > $2 ORDER BY id LIMIT 200`,
        [chat.id, after],
      )
      return { messages, status: chat.status, typing: chat.needs_reply && chat.status === 'bot' }
    })

    app.post('/messages', { config: { rateLimit: { max: 12, timeWindow: '1 minute', ...perToken } } }, async (request, reply) => {
      const { text } = input(z.object({ text: z.string().max(MAX_MESSAGE) }), request.body)
      if (!visible(text)) throw new HttpError(400, 'The message is empty')
      const chat = await chatOf(request)
      return reply.code(202).send({ id: await receive(chat.id, text, detectLang(text)) })
    })

    app.post('/messages/:id/rating', async (request, reply) => {
      const { id } = input(z.object({ id: z.coerce.number().int().positive() }), request.params)
      const { value } = input(z.object({ value: z.union([z.literal(1), z.literal(-1)]) }), request.body)
      const chat = await chatOf(request)
      if (!(await rate(chat.id, id, value, brain))) throw new HttpError(404, 'No such message')
      return reply.code(204).send()
    })

    app.post('/person', { config: { rateLimit: { max: 5, timeWindow: '1 minute', ...perToken } } }, async (request, reply) => {
      await requestPerson((await chatOf(request)).id, 'customer_asked', brain)
      return reply.code(204).send()
    })
  }
}

/** Public help centre: the pages that sources link to. */
export async function helpRoutes(app: FastifyInstance) {
  app.get('/', () => rows(`SELECT slug, title, lang FROM documents WHERE url IS NULL ORDER BY lang DESC, title`))

  app.get('/:slug', async (request) => {
    const { slug } = input(z.object({ slug: z.string() }), request.params)
    const page = await row<{ id: number; title: string; lang: string }>('SELECT id, title, lang FROM documents WHERE slug = $1 AND url IS NULL', [slug])
    if (!page) throw new HttpError(404, 'No such article')
    const sections = await rows('SELECT anchor, heading, content FROM chunks WHERE document_id = $1 AND NOT quarantined ORDER BY position', [page.id])
    return { title: page.title, lang: page.lang, sections }
  })
}
