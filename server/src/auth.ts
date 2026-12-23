import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { row, rows } from './db.ts'

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>

export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt, 32)).toString('hex')}`
}

async function passwordMatches(password: string, stored: string) {
  const [salt = '', hash = ''] = stored.split(':')
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'))
}

const unknownOperator = hashPassword(newToken())

export async function login(email: string, password: string) {
  const operator = await row<{ id: number; password_hash: string }>(
    'SELECT id, password_hash FROM operators WHERE email = lower($1)',
    [email],
  )
  // The same work for an unknown email, so that timing does not reveal who has an account.
  const matches = await passwordMatches(password, operator?.password_hash ?? (await unknownOperator))
  if (!operator || !matches) return undefined
  const token = newToken()
  await rows('DELETE FROM sessions WHERE expires_at < now()')
  await rows(`INSERT INTO sessions VALUES ($1, $2, now() + interval '12 hours')`, [hashToken(token), operator.id])
  return token
}

export const logout = (token: string) => rows('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])

export const operatorOf = (token: string) =>
  row<{ id: number; email: string }>(
    `SELECT o.id, o.email FROM sessions s JOIN operators o ON o.id = s.operator_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  )
