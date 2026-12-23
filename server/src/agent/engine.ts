import { config } from '../config.ts'
import { row, rows, transaction, type Db } from '../db.ts'
import type { Lang } from '../kb/text.ts'
import { ClaudeBrain, SYSTEM } from './claude.ts'
import { leaksPrompt, looksLikeInjection, removeLinks, visible } from './guard.ts'
import { MockBrain } from './mock.ts'
import { handoffNotice } from './texts.ts'
import { Toolbox } from './tools.ts'
import { pending, type Answer, type Brain, type Line, type Reason, type Source, type Turn, type Usage } from './types.ts'

const HISTORY = 20
const ATTEMPTS = 2
const SUSPICIOUS_LIMIT = 3
const WANTS_PERSON =
  /(оператор|менеджер|жив(а|у|ою|ої) людин|з людиною|людину|консультант|\b(human|operator|real person|live agent|manager|representative)\b|(talk|speak|chat) (to|with) (a |an )?(person|someone|agent))/iu
// "When do operators work?" is a question, not a request.
const ABOUT_PERSON = /(коли|о котрій|до котрої|графік|години|when|what time|hours|open)/iu

const fallback = new MockBrain()
export const createBrain = (): Brain => (config.llm.driver === 'claude' ? new ClaudeBrain() : new MockBrain())

type Claimed = { id: string; lang: Lang; attempts: number; answered_id: number }

/** The queue is the table itself, so a restart loses nothing and one conversation is never answered twice at once. */
const claim = () =>
  row<Claimed>(
    `UPDATE conversations SET locked_until = now() + interval '5 minutes', attempts = attempts + 1
     WHERE id = (SELECT id FROM conversations
                 WHERE needs_reply AND status = 'bot' AND (locked_until IS NULL OR locked_until < now())
                 ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id, lang, attempts, answered_id`,
  )

type Message = Line & { id: number; flags: string[] }

/** The last messages of the conversation. Those that wait for an answer are at the end, even if the agent wrote after them. */
async function load(id: string, answered = 0) {
  const messages = await rows<Message>(
    `SELECT id, role, text, flags FROM (SELECT * FROM messages WHERE conversation_id = $1 AND role <> 'notice' ORDER BY id DESC LIMIT ${HISTORY}) m ORDER BY id`,
    [id],
  )
  const waits = (message: Message) => message.role === 'customer' && message.id > answered
  return [...messages.filter((message) => !waits(message)), ...messages.filter(waits)]
}

const tokensToday = async () =>
  (await row<{ total: number }>(`SELECT coalesce(sum(input_tokens + output_tokens), 0) AS total FROM runs WHERE created_at > date_trunc('day', now())`))!.total

/** Reasons that do not need a model. They are checked first: cheaper, and the customer cannot talk the model out of them. */
async function decideWithoutModel(conversation: Claimed, turn: Turn, brain: Brain): Promise<Reason | undefined> {
  if (conversation.attempts > ATTEMPTS) return 'failed'
  const text = pending(turn)
  if (WANTS_PERSON.test(text) && !ABOUT_PERSON.test(text)) return 'customer_asked'
  const suspicious = await row<{ count: number }>(
    `SELECT count(*) AS count FROM messages WHERE conversation_id = $1 AND 'suspicious' = ANY(flags) AND created_at > now() - interval '1 day'`,
    [conversation.id],
  )
  if (suspicious!.count >= SUSPICIOUS_LIMIT) return 'suspicious'
  if (brain.model !== fallback.model && (await tokensToday()) >= config.llm.dailyTokens) return 'limit'
  return undefined
}

/** The last check before the customer sees the text. */
export function review(answer: Answer, tools: Pick<Toolbox, 'acted'>): { text: string; sources: Source[]; flags: string[]; handoff?: Reason } {
  const text = removeLinks(visible(answer.text))
  const empty = { text: '', sources: [], flags: [] }
  if (leaksPrompt(text, SYSTEM)) return { ...empty, handoff: 'suspicious' }
  if (answer.handoff) {
    // Before a hand-off only a sourced part is worth showing.
    return answer.sources.length && text ? { text, sources: answer.sources, flags: [], handoff: answer.handoff } : { ...empty, handoff: answer.handoff }
  }
  if (!text) return { ...empty, handoff: 'no_answer' }
  if (answer.sources.length || tools.acted) return { text, sources: answer.sources, flags: [] }
  // No source and no completed action: only small talk may pass, and small talk is short and has no numbers.
  const numbers = /\d/.test(text.replace(/SV-\d{5}/g, ''))
  if (!answer.conversational || text.length > 400 || numbers) return { ...empty, handoff: 'no_answer' }
  return { text, sources: [], flags: ['no_source'] }
}

export async function escalate(db: Db, id: string, lang: Lang, reason: Reason, summary: string) {
  await rows(
    `UPDATE conversations SET status = 'waiting', escalation_reason = $2, summary = $3, escalated_at = now(), needs_reply = false,
     locked_until = NULL, attempts = 0, updated_at = now() WHERE id = $1`,
    [id, reason, summary],
    db,
  )
  await rows(
    `INSERT INTO escalations (conversation_id, reason, question)
     SELECT $1, $2, coalesce((SELECT text FROM messages WHERE conversation_id = $1 AND role = 'customer' ORDER BY id DESC LIMIT 1), '')`,
    [id, reason],
    db,
  )
  await addMessage(db, id, 'notice', handoffNotice(lang, reason))
}

export async function addMessage(db: Db, id: string, role: 'customer' | 'agent' | 'operator' | 'notice', text: string, extra: { sources?: Source[]; flags?: string[] } = {}) {
  const saved = await row<{ id: number }>(
    `INSERT INTO messages (conversation_id, role, text, sources, flags, delivered)
     SELECT id, $2, $3, $4, $5, $2 = 'customer' OR channel = 'web' FROM conversations WHERE id = $1 RETURNING id`,
    [id, role, text, JSON.stringify(extra.sources ?? []), extra.flags ?? []],
    db,
  )
  return saved!.id
}

export async function summarize(brain: Brain, turn: Turn, reason: Reason): Promise<{ text: string; usage: Usage }> {
  // Without a working model or without a budget the operator still gets a short note.
  if (reason === 'limit' || reason === 'failed') return fallback.summarize(turn, reason)
  try {
    return await brain.summarize(turn, reason)
  } catch (error) {
    console.error('summary:', (error as Error).message)
    return fallback.summarize(turn, reason)
  }
}

/** Answers one conversation from the queue. Returns false when the queue is empty. */
export async function processNext(brain: Brain): Promise<boolean> {
  const conversation = await claim()
  if (!conversation) return false
  const started = performance.now()
  const messages = await load(conversation.id, conversation.answered_id)
  const lastSeen = Math.max(0, ...messages.map((message) => message.id))
  const turn: Turn = { lang: conversation.lang, history: messages.map(({ role, text }) => ({ role, text })) }
  if (!pending(turn)) {
    await rows('UPDATE conversations SET needs_reply = false, locked_until = NULL, attempts = 0 WHERE id = $1', [conversation.id])
    return true
  }

  const usage: Usage = { input: 0, output: 0 }
  const add = (more: Usage) => {
    usage.input += more.input
    usage.output += more.output
  }
  let result: ReturnType<typeof review>
  let summary = ''
  try {
    const reason = await decideWithoutModel(conversation, turn, brain)
    if (reason) result = { text: '', sources: [], flags: [], handoff: reason }
    else {
      const start = messages.findLastIndex((message) => message.role !== 'customer') + 1
      const suspicious = messages.slice(start).some((message) => message.flags.includes('suspicious'))
      const tools = new Toolbox(conversation.id, turn, { suspicious })
      const answer = await brain.answer(turn, tools)
      add(answer.usage)
      result = review(answer, tools)
    }
    if (result.handoff) {
      const note = await summarize(brain, turn, result.handoff)
      add(note.usage)
      summary = note.text
    }
  } catch (error) {
    // The message stays in the queue. After the second failure the next attempt gives it to a person.
    console.error(`conversation ${conversation.id}, attempt ${conversation.attempts}:`, (error as Error).message)
    await rows(`UPDATE conversations SET locked_until = now() + interval '3 seconds' WHERE id = $1`, [conversation.id])
    return true
  }

  await transaction(async (db) => {
    const current = await row<{ status: string }>('SELECT status FROM conversations WHERE id = $1 FOR UPDATE', [conversation.id], db)
    await rows(
      'INSERT INTO runs (conversation_id, model, outcome, input_tokens, output_tokens, duration_ms) VALUES ($1, $2, $3, $4, $5, $6)',
      [conversation.id, brain.model, result.handoff ?? 'answered', usage.input, usage.output, Math.round(performance.now() - started)],
      db,
    )
    // An operator took the conversation while the agent was thinking: the person has the word now.
    if (current?.status !== 'bot') return
    if (result.text) await addMessage(db, conversation.id, 'agent', result.text, result)
    if (result.handoff) return escalate(db, conversation.id, conversation.lang, result.handoff, summary)
    await rows(
      `UPDATE conversations SET locked_until = NULL, attempts = 0, answered_id = $2, updated_at = now(),
       needs_reply = EXISTS (SELECT 1 FROM messages WHERE conversation_id = $1 AND role = 'customer' AND id > $2) WHERE id = $1`,
      [conversation.id, lastSeen],
      db,
    )
  })
  return true
}

const flagsOf = (text: string) => (looksLikeInjection(text) ? ['suspicious'] : [])

/** Saves a customer message from any channel. The answer is prepared by the queue. */
export async function receive(id: string, raw: string, lang: Lang | undefined) {
  const text = visible(raw)
  return transaction(async (db) => {
    const messageId = await addMessage(db, id, 'customer', text, { flags: flagsOf(text) })
    await rows(
      `UPDATE conversations SET lang = coalesce($2, lang), updated_at = now(),
       -- A closed conversation starts again with the agent.
       status = CASE WHEN status = 'closed' THEN 'bot' ELSE status END,
       summary = CASE WHEN status = 'closed' THEN NULL ELSE summary END,
       escalation_reason = CASE WHEN status = 'closed' THEN NULL ELSE escalation_reason END,
       needs_reply = status IN ('bot', 'closed') WHERE id = $1`,
      [id, lang ?? null],
      db,
    )
    return messageId
  })
}

/** The customer pressed "call a person" or rated two answers as bad. */
export async function requestPerson(id: string, reason: Reason, brain: Brain) {
  const conversation = await row<{ lang: Lang; status: string }>('SELECT lang, status FROM conversations WHERE id = $1', [id])
  if (conversation?.status !== 'bot') return
  const messages = await load(id)
  const note = await summarize(brain, { lang: conversation.lang, history: messages }, reason)
  await transaction(async (db) => {
    const current = await row<{ status: string }>('SELECT status FROM conversations WHERE id = $1 FOR UPDATE', [id], db)
    if (current?.status === 'bot') await escalate(db, id, conversation.lang, reason, note.text)
  })
}

export async function rate(id: string, messageId: number, value: 1 | -1, brain: Brain) {
  const rated = await rows(
    `UPDATE messages SET rating = $3 WHERE id = $2 AND conversation_id = $1 AND role = 'agent' RETURNING id`,
    [id, messageId, value],
  )
  if (!rated.length) return false
  const bad = await row<{ count: number }>('SELECT count(*) AS count FROM messages WHERE conversation_id = $1 AND rating = -1', [id])
  if (value === -1 && bad!.count >= 2) await requestPerson(id, 'unhappy', brain)
  return true
}

/** Several conversations at once, each by its own loop. */
export function startWorkers(brain: Brain, count = 4) {
  let running = true
  const loops = Array.from({ length: count }, async () => {
    while (running) {
      const busy = await processNext(brain).catch((error) => {
        console.error('queue:', (error as Error).message)
        return false
      })
      if (!busy) await new Promise((resolve) => setTimeout(resolve, 400))
    }
  })
  return async () => {
    running = false
    await Promise.all(loops)
  }
}
