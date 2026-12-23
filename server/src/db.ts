import { readFile } from 'node:fs/promises'
import pg from 'pg'
import { config } from './config.ts'

// bigint ids fit in a JS number here, and dates are sent as plain text.
pg.types.setTypeParser(20, Number)
pg.types.setTypeParser(1082, (value) => value)

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 12, options: '-c hnsw.iterative_scan=strict_order' })
// A broken idle connection must not stop the service: the pool opens a new one.
pool.on('error', (error) => console.error('database:', error.message))

export type Db = Pick<pg.PoolClient, 'query'>

export async function rows<T>(sql: string, values: unknown[] = [], db: Db = pool): Promise<T[]> {
  return (await db.query(sql, values)).rows as T[]
}

export async function row<T>(sql: string, values: unknown[] = [], db: Db = pool): Promise<T | undefined> {
  return (await rows<T>(sql, values, db))[0]
}

export async function transaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function createSchema() {
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
}
