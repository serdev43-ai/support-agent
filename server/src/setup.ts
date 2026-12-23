/** One-shot before the start: database schema, the operator, and demo data. Safe to run again. */
import { hashPassword } from './auth.ts'
import { config } from './config.ts'
import { createSchema, pool, row, rows } from './db.ts'
import { seedConversations, seedOrders } from './demo.ts'
import { ingestFolder } from './kb/ingest.ts'

await createSchema()
await rows(
  `INSERT INTO operators (email, password_hash) VALUES (lower($1), $2) ON CONFLICT (email) DO UPDATE SET password_hash = $2`,
  [config.operatorEmail, await hashPassword(config.operatorPassword)],
)
// The previous address must not stay as a second way in.
await rows('DELETE FROM operators WHERE email <> lower($1)', [config.operatorEmail])

const empty = async (table: 'documents' | 'conversations') => !(await row(`SELECT 1 FROM ${table} LIMIT 1`))
if (config.demo) {
  // Only into an empty base: a document deleted by the operator does not come back.
  if (await empty('documents')) {
    const documents = await ingestFolder()
    console.log(`Knowledge base: ${documents.length} documents, ${documents.reduce((sum, item) => sum + item.chunks, 0)} sections`)
  }
  await seedOrders()
  if (await empty('conversations')) console.log(`Demo conversations: ${await seedConversations()}`)
}
await pool.end()
