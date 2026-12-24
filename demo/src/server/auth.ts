import { config } from '../../../server/src/config.ts'
import { row, rows } from './db.ts'

/** Everything here stays in the browser of the visitor, so there is nothing to protect. The real login is in server/src/auth.ts. */
export const newToken = () => crypto.randomUUID()
export const hashToken = (token: string) => token

export async function login(email: string, password: string) {
  if (email.toLowerCase() !== config.operatorEmail || password !== config.operatorPassword) return undefined
  const operator = await row<{ id: number }>(
    `INSERT INTO operators (email, password_hash) VALUES ($1, '') ON CONFLICT (email) DO UPDATE SET password_hash = '' RETURNING id`,
    [config.operatorEmail],
  )
  const token = newToken()
  await rows(`INSERT INTO sessions VALUES ($1, $2, now() + interval '12 hours')`, [token, operator!.id])
  return token
}

export const logout = (token: string) => rows('DELETE FROM sessions WHERE token_hash = $1', [token])

export const operatorOf = (token: string) =>
  row<{ id: number; email: string }>('SELECT o.id, o.email FROM sessions s JOIN operators o ON o.id = s.operator_id WHERE s.token_hash = $1', [token])
