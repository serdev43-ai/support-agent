import multipart from '@fastify/multipart'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { addMessage } from '../agent/engine.ts'
import { MAX_MESSAGE, visible } from '../agent/guard.ts'
import { STATUS_NOTICES } from '../agent/texts.ts'
import { login, logout, operatorOf } from '../auth.ts'
import { config } from '../config.ts'
import { row, rows, transaction } from '../db.ts'
import { ingest, ingestUrl } from '../kb/ingest.ts'
import { parseFile } from '../kb/parse.ts'
import type { Lang } from '../kb/text.ts'
import { HttpError, input } from './errors.ts'

const COOKIE = 'session'
const cookie = { path: '/api', httpOnly: true, sameSite: 'strict', secure: config.secureCookie } as const
const uuid = z.object({ id: z.uuid() })
const numeric = z.object({ id: z.coerce.number().int().positive() })

export async function sessionRoutes(app: FastifyInstance) {
  app.post('/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { email, password } = input(z.object({ email: z.string().max(200), password: z.string().max(200) }), request.body)
    const token = await login(email, password)
    if (!token) throw new HttpError(401, 'Wrong email or password')
    return reply.setCookie(COOKIE, token, { ...cookie, maxAge: 12 * 3600 }).code(204).send()
  })

  app.post('/logout', async (request, reply) => {
    if (request.cookies[COOKIE]) await logout(request.cookies[COOKIE])
    return reply.clearCookie(COOKIE, cookie).code(204).send()
  })
}

/** Everything here needs a login. */
export async function operatorRoutes(app: FastifyInstance) {
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 1 } })

  app.addHook('onRequest', async (request) => {
    const token = request.cookies[COOKIE]
    if (!token || !(await operatorOf(token))) throw new HttpError(401, 'Log in first')
  })

  app.get('/me', async (request) => ({ email: (await operatorOf(request.cookies[COOKIE]!))!.email, model: config.llm.driver, demo: config.demo }))

  app.get('/conversations', async (request) => {
    const { filter } = input(z.object({ filter: z.enum(['waiting', 'open', 'closed']).default('open') }), request.query)
    const where = { waiting: `c.status IN ('waiting', 'operator')`, open: `c.status <> 'closed'`, closed: `c.status = 'closed'` }[filter]
    const conversations = await rows(
      `SELECT c.id, c.channel, c.customer, c.status, c.escalation_reason AS reason, c.updated_at AS at, m.text AS last, m.role AS last_role,
         (SELECT count(*) FROM messages WHERE conversation_id = c.id AND rating = -1) AS bad
       FROM conversations c JOIN LATERAL (SELECT text, role FROM messages WHERE conversation_id = c.id AND role <> 'notice' ORDER BY id DESC LIMIT 1) m ON true
       WHERE ${where}
       -- Those who wait for a person come first, the longest wait on top.
       ORDER BY c.status = 'waiting' DESC, CASE WHEN c.status = 'waiting' THEN c.escalated_at END, c.updated_at DESC LIMIT 100`,
    )
    const waiting = await row<{ count: number }>(`SELECT count(*) AS count FROM conversations WHERE status = 'waiting'`)
    return { conversations, waiting: waiting!.count }
  })

  app.get('/conversations/:id', async (request) => {
    const { id } = input(uuid, request.params)
    const conversation = await row(
      `SELECT id, channel, customer, lang, status, escalation_reason AS reason, summary, escalated_at, created_at FROM conversations WHERE id = $1`,
      [id],
    )
    if (!conversation) throw new HttpError(404, 'No such conversation')
    const [messages, tools, tickets] = await Promise.all([
      rows('SELECT id, role, text, sources, flags, rating, created_at AS at FROM messages WHERE conversation_id = $1 ORDER BY id', [id]),
      rows('SELECT id, name, input, result, created_at AS at FROM tool_calls WHERE conversation_id = $1 ORDER BY id', [id]),
      rows('SELECT id, subject, status FROM tickets WHERE conversation_id = $1 ORDER BY id', [id]),
    ])
    return { ...conversation, messages, tools, tickets }
  })

  app.post('/conversations/:id/messages', async (request, reply) => {
    const { id } = input(uuid, request.params)
    const text = visible(input(z.object({ text: z.string().max(MAX_MESSAGE) }), request.body).text)
    if (!text) throw new HttpError(400, 'The message is empty')
    await transaction(async (db) => {
      const found = await row(
        `UPDATE conversations SET status = 'operator', needs_reply = false, updated_at = now() WHERE id = $1 RETURNING id`,
        [id],
        db,
      )
      if (!found) throw new HttpError(404, 'No such conversation')
      await addMessage(db, id, 'operator', text)
    })
    return reply.code(201).send()
  })

  app.post('/conversations/:id/status', async (request, reply) => {
    const { id } = input(uuid, request.params)
    const { status } = input(z.object({ status: z.enum(['operator', 'bot', 'closed']) }), request.body)
    await transaction(async (db) => {
      const before = await row<{ status: string; lang: Lang }>('SELECT status, lang FROM conversations WHERE id = $1 FOR UPDATE', [id], db)
      if (!before) throw new HttpError(404, 'No such conversation')
      if (before.status === status) return
      await rows(
        `UPDATE conversations SET status = $2, needs_reply = false, attempts = 0, updated_at = now(),
         -- The agent continues from the next message, not from those the person has already read.
         answered_id = coalesce((SELECT max(id) FROM messages WHERE conversation_id = $1), 0) WHERE id = $1`,
        [id, status],
        db,
      )
      await addMessage(db, id, 'notice', STATUS_NOTICES[status][before.lang])
    })
    return reply.code(204).send()
  })

  app.get('/tickets', () =>
    rows(
      `SELECT t.id, t.subject, t.description, t.status, t.created_at AS at, t.conversation_id FROM tickets t
       ORDER BY t.status = 'open' DESC, t.id DESC LIMIT 200`,
    ),
  )

  app.post('/tickets/:id/status', async (request, reply) => {
    const { status } = input(z.object({ status: z.enum(['open', 'done']) }), request.body)
    const { id } = input(numeric, request.params)
    if (!(await row('UPDATE tickets SET status = $2 WHERE id = $1 RETURNING id', [id, status]))) throw new HttpError(404, 'No such ticket')
    return reply.code(204).send()
  })

  app.get('/documents', async () => ({
    importHosts: config.importHosts,
    documents: await rows(
      `SELECT d.id, d.slug, d.title, d.lang, d.kind, d.url, d.updated_at AS at, count(c.*) AS chunks,
         coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'heading', c.heading, 'content', c.content)) FILTER (WHERE c.quarantined), '[]') AS quarantined
       FROM documents d LEFT JOIN chunks c ON c.document_id = d.id GROUP BY d.id ORDER BY d.lang DESC, d.title`,
    ),
  }))

  app.post('/documents', async (request) => {
    const file = await request.file()
    if (!file) throw new HttpError(400, 'Choose a file')
    const data = await file.toBuffer()
    return ingest(await parseFile(file.filename, new Uint8Array(data)), { name: file.filename })
  })

  app.post('/documents/link', async (request) => ingestUrl(input(z.object({ url: z.string().max(500) }), request.body).url.trim()))

  app.delete('/documents/:id', async (request, reply) => {
    if (!(await row('DELETE FROM documents WHERE id = $1 RETURNING id', [input(numeric, request.params).id]))) throw new HttpError(404, 'No such document')
    return reply.code(204).send()
  })

  // A person read the suspicious section and says that it is normal text.
  app.post('/chunks/:id/approve', async (request, reply) => {
    if (!(await row('UPDATE chunks SET quarantined = false WHERE id = $1 RETURNING id', [input(numeric, request.params).id]))) throw new HttpError(404, 'No such section')
    return reply.code(204).send()
  })

  app.get('/stats', async () => {
    const month = `created_at > now() - interval '30 days'`
    const [totals, reasons, gaps] = await Promise.all([
      row<Record<string, number>>(
        `SELECT
           (SELECT count(*) FROM conversations WHERE ${month}) AS conversations,
           (SELECT count(*) FROM conversations WHERE ${month} AND escalated_at IS NOT NULL) AS escalated,
           (SELECT count(*) FROM messages WHERE ${month} AND role = 'agent') AS answers,
           (SELECT count(*) FROM messages WHERE ${month} AND role = 'agent' AND sources <> '[]') AS sourced,
           (SELECT count(*) FROM messages WHERE ${month} AND rating = 1) AS good,
           (SELECT count(*) FROM messages WHERE ${month} AND rating = -1) AS bad,
           (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) FROM runs WHERE ${month}) AS median_ms,
           (SELECT coalesce(sum(input_tokens + output_tokens), 0) FROM runs WHERE created_at > date_trunc('day', now())) AS tokens_today`,
      ),
      rows(`SELECT outcome AS reason, count(*) AS count FROM runs WHERE ${month} AND outcome <> 'answered' GROUP BY 1 ORDER BY 2 DESC`),
      // Questions without an answer: what to add to the knowledge base next.
      rows(
        `SELECT c.id, c.escalated_at AS at, (SELECT text FROM messages m WHERE m.conversation_id = c.id AND m.role = 'customer' AND m.created_at <= c.escalated_at
           ORDER BY m.id DESC LIMIT 1) AS question
         FROM conversations c WHERE c.escalation_reason = 'no_answer' AND c.escalated_at > now() - interval '30 days' ORDER BY c.escalated_at DESC LIMIT 20`,
      ),
    ])
    return { ...totals!, reasons, gaps }
  })
}

