import type { Lang } from '../kb/text.ts'
import type { Toolbox } from './tools.ts'

export const REASONS = ['customer_asked', 'no_answer', 'needs_person', 'unhappy', 'suspicious', 'limit', 'failed'] as const
export type Reason = (typeof REASONS)[number]

export type Source = { title: string; url: string; quote: string }
export type Line = { role: 'customer' | 'agent' | 'operator'; text: string }

export type Turn = {
  lang: Lang
  /** Ends with one or more customer messages that have no answer yet. */
  history: Line[]
}

export type Usage = { input: number; output: number }

export type Answer = {
  text: string
  sources: Source[]
  /** The model says that the text has no facts: a greeting, a question to the customer, a refusal to talk about the weather. */
  conversational: boolean
  handoff?: Reason
  usage: Usage
}

/** Everything that depends on a model. Limits, checks and access to data are outside. */
export interface Brain {
  readonly model: string
  answer(turn: Turn, tools: Toolbox): Promise<Answer>
  summarize(turn: Turn, reason: Reason): Promise<{ text: string; usage: Usage }>
}

/** Customer messages that wait for an answer. */
export function pending(turn: Turn): string {
  const start = turn.history.findLastIndex((line) => line.role !== 'customer') + 1
  return turn.history.slice(start).map((line) => line.text).join('\n')
}
