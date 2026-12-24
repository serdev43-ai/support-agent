import { createBrain, processNext } from '../../../server/src/agent/engine.ts'
import { seedConversations, seedOrders } from '../../../server/src/demo.ts'
import { buildApp } from '../../../server/src/http/app.ts'
import { ingestFolder } from '../../../server/src/kb/ingest.ts'
import { clear, createSchema, open, row, rows } from './db.ts'
import type { App, Call, Result } from './stubs/fastify.ts'

/** Must grow when the schema or the seed changes: a visitor with an older base then gets a new one. */
const VERSION = 1

const fresh = () => row(`SELECT 1 FROM demo WHERE version = $1 AND created_at > now() - interval '24 hours'`, [VERSION]).catch(() => undefined)

async function fill() {
  await clear()
  await createSchema()
  await ingestFolder()
  await seedOrders()
  await seedConversations()
  await rows('CREATE TABLE demo (version int NOT NULL, created_at timestamptz NOT NULL DEFAULT now())')
  await rows('INSERT INTO demo (version) VALUES ($1)', [VERSION])
}

/** The whole server: database, routes and the agent. */
export async function startServer(folder?: string) {
  await open(folder)
  if (!(await fresh())) await fill()
  const brain = createBrain()
  const app = (await buildApp(brain)) as unknown as App

  // On a real server the queue is read all the time. Here only a request can add something to it.
  let work = Promise.resolve()
  const answer = (delay: number) => {
    work = work.then(async () => {
      await new Promise((resolve) => setTimeout(resolve, delay))
      while (await processNext(brain));
    }).catch((error) => console.error('queue:', error))
    return work
  }
  void answer(0)

  return async (call: Call, delay = 600): Promise<Result> => {
    if (call.url === '/api/reset') {
      await work
      await fill()
      return { status: 204 }
    }
    const result = await app.call(call)
    if (call.method === 'POST' && call.url === '/api/chat/messages') void answer(delay)
    return result
  }
}
