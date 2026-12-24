import { PGlite, type Transaction } from '@electric-sql/pglite'
import schema from '../../../server/src/schema.sql?raw'

/** PostgreSQL compiled to WebAssembly instead of a server. Replaces server/src/db.ts. */
export type Db = { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> }

const parsers = { 20: Number, 1082: (value: string) => value }
let base: PGlite

export async function open(folder?: string) {
  base = await PGlite.create(folder, { relaxedDurability: true, parsers })
}
export const close = () => base.close()
export const pool: Db = { query: (sql, values) => base.query(sql, values) }

export async function rows<T>(sql: string, values: unknown[] = [], db: Db = pool): Promise<T[]> {
  return (await db.query(sql, values)).rows as T[]
}

export async function row<T>(sql: string, values: unknown[] = [], db: Db = pool): Promise<T | undefined> {
  return (await rows<T>(sql, values, db))[0]
}

export const transaction = <T>(work: (db: Db) => Promise<T>): Promise<T> => base.transaction((db: Transaction) => work(db as Db)) as Promise<T>

/** The model that turns text into vectors is 118 MB, too much for a page. The column stays empty of meaning. */
export async function createSchema() {
  await base.exec(schema.replace('CREATE EXTENSION IF NOT EXISTS vector;', '').replace('vector(384)', 'text').replace(/^CREATE INDEX.*USING hnsw.*$/m, ''))
}

export async function clear() {
  await base.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
}
