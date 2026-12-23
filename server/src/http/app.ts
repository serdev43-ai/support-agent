import fastifyCookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import type { Brain } from '../agent/types.ts'
import { row } from '../db.ts'
import { DocumentError } from '../kb/parse.ts'
import { chatRoutes, helpRoutes } from './chat.ts'
import { operatorRoutes, sessionRoutes } from './operator.ts'

export async function buildApp(brain: Brain, { logger = false } = {}) {
  // Only nginx can reach this port. It replaces X-Forwarded-For, so the address cannot be forged.
  const app = Fastify({ trustProxy: true, bodyLimit: 64 * 1024, logger: logger && { level: 'warn' } })

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof DocumentError) return reply.code(422).send({ error: error.message })
    const status = error.statusCode ?? 500
    if (status < 500) return reply.code(status).send({ error: error.message })
    request.log.error(error)
    return reply.code(500).send({ error: 'Something went wrong' })
  })
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'Not found' }))

  await app.register(fastifyCookie)
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' })

  app.get('/api/health', { config: { rateLimit: false } }, async () => ({ ok: (await row('SELECT 1 AS ok')) !== undefined }))
  await app.register(chatRoutes(brain), { prefix: '/api/chat' })
  await app.register(helpRoutes, { prefix: '/api/help' })
  await app.register(sessionRoutes, { prefix: '/api' })
  await app.register(operatorRoutes, { prefix: '/api' })
  return app
}
