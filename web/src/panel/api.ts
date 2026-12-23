import { ref } from 'vue'
import type { Lang, Message, Source, Status } from '../shared/types'

export type Me = { email: string; model: string; demo: boolean }
export type Row = { id: string; channel: 'web' | 'telegram'; customer: string; status: Status; reason: string | null; at: string; last: string; last_role: string; bad: number }
export type Conversation = {
  id: string; channel: 'web' | 'telegram'; customer: string; lang: Lang; status: Status; reason: string | null; summary: string | null; created_at: string
  messages: (Message & { flags: string[]; sources: Source[] })[]
  tools: { id: number; name: string; input: Record<string, string>; result: string; at: string }[]
  tickets: { id: number; subject: string; status: string }[]
}
export type Ticket = { id: number; subject: string; description: string; status: 'open' | 'done'; at: string; conversation_id: string }
export type Document = { id: number; slug: string; title: string; lang: Lang; kind: string; url: string | null; at: string; chunks: number; quarantined: { id: number; heading: string; content: string }[] }
export type Stats = {
  conversations: number; escalated: number; answers: number; sourced: number; good: number; bad: number; median_ms: number | null; tokens_today: number
  reasons: { reason: string; count: number }[]
  gaps: { id: string; at: string; question: string }[]
}

/** undefined: not known yet, null: logged out. */
export const me = ref<Me | null>()

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T = void>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> {
  const form = body instanceof FormData
  let response: Response
  try {
    response = await fetch(`/api${path}`, { method, headers: body && !form ? { 'content-type': 'application/json' } : {}, body: form ? body : body && JSON.stringify(body) })
  } catch {
    throw new ApiError(0, '')
  }
  const data = await response.json().catch(() => undefined)
  if (response.status === 401 && path !== '/login') me.value = null
  if (!response.ok) throw new ApiError(response.status, data?.error ?? '')
  return data
}
