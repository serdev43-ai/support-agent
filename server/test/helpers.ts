import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { config } from '../src/config.ts'
import { createSchema, pool } from '../src/db.ts'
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
      if (kb) await ingestFolder()
    },
    async stop() {
      await pool.end()
      await run(`DROP DATABASE ${name} WITH (FORCE)`)
    },
  }
}
