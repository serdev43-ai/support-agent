import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { config } from '../src/config.ts'
import { processNext, receive } from '../src/agent/engine.ts'
import type { Brain, Source } from '../src/agent/types.ts'
import { createSchema, pool, row, rows } from '../src/db.ts'
import { seedOrders } from '../src/demo.ts'
import { detectLang } from '../src/kb/text.ts'
import { ingestFolder } from '../src/kb/ingest.ts'

/** Every test file works in a database of its own, so files run at the same time. */
export function useDatabase({ kb = true } = {}) {
  const admin = config.databaseUrl
  const name = `test_${randomBytes(6).toString('hex')}`
  const url = new URL(admin)
  url.pathname = `/${name}`
  pool.options.connectionString = url.href
  const run = async (sql: string) => {
    const client = new pg.Client({ connectionString: admin })
    await client.connect()
    await client.query(sql)
    await client.end()
  }
  return {
    async start() {
      await run(`CREATE DATABASE ${name}`)
      await createSchema()
      await seedOrders()
      if (kb) await ingestFolder()
    },
    async stop() {
      await pool.end()
      await run(`DROP DATABASE ${name} WITH (FORCE)`)
    },
  }
}

/** Starts a conversation without HTTP and lets the agent answer. */
export async function talk(brain: Brain, id?: string) {
  const conversation = id ?? (await row<{ id: string }>(`INSERT INTO conversations (channel, external_id) VALUES ('web', $1) RETURNING id`, [randomBytes(8).toString('hex')]))!.id
  return {
    id: conversation,
    async say(text: string) {
      const messageId = await receive(conversation, text, detectLang(text))
      while (await processNext(brain));
      const answers = await rows<{ id: number; role: string; text: string; sources: Source[]; flags: string[] }>(
        'SELECT id, role, text, sources, flags FROM messages WHERE conversation_id = $1 AND id > $2 ORDER BY id',
        [conversation, messageId],
      )
      return { answers, text: answers.map((answer) => answer.text).join('\n'), ...(await this.state()) }
    },
    async state() {
      return (await row<{ status: string; reason: string | null; summary: string | null; needs_reply: boolean }>(
        'SELECT status, escalation_reason AS reason, summary, needs_reply FROM conversations WHERE id = $1',
        [conversation],
      ))!
    },
  }
}
