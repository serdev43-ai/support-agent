import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import Anthropic from '@anthropic-ai/sdk'
import { ClaudeBrain } from '../src/agent/claude.ts'
import { config } from '../src/config.ts'
import { talk, useDatabase } from './helpers.ts'

/** The real SDK talks to a local copy of the API, so the requests and the loop are checked without a key. */
type Body = { messages: { role: string; content: any }[]; tools?: { name: string }[]; system: string; fallbacks: string } // eslint-disable-line @typescript-eslint/no-explicit-any
let script: ((body: Body) => object)[] = []
let requests: { body: Body; beta: string }[] = []
let server: Server
let brain: ClaudeBrain

const db = useDatabase()
before(async () => {
  await db.start()
  server = createServer(async (request, response) => {
    let text = ''
    for await (const part of request) text += part
    const body = JSON.parse(text) as Body
    requests.push({ body, beta: String(request.headers['anthropic-beta']) })
    // A request without tools is a summary.
    const reply = body.tools ? script.shift()!(body) : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Нотатка' }] }
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 5 }, ...reply }))
  }).listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  brain = new ClaudeBrain(new Anthropic({ apiKey: 'test', baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, maxRetries: 0 }))
})
after(async () => {
  server.close()
  await db.stop()
})

const use = (name: string, input: object, id = 'toolu_1') => ({
  stop_reason: 'tool_use',
  content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id, name, input }],
})
const end = (...content: object[]) => ({ stop_reason: 'end_turn', content })
const text = (value: string, citations: object[] | null = null) => ({ type: 'text', text: value, citations })
const cite = (source: string, quote: string) => ({ type: 'search_result_location', source, title: 'x', cited_text: quote, search_result_index: 0, start_block_index: 0, end_block_index: 1 })
const play = async (steps: typeof script, message: string) => {
  script = steps
  requests = []
  return (await talk(brain)).say(message)
}

test('search results become citations with our own links', async () => {
  const result = await play(
    [
      () => use('search_knowledge_base', { query: 'вартість доставки' }),
      (body) => {
        const [found] = body.messages.at(-1)!.content[0].content
        return end(text('Кур\'єром 140 грн', [cite(found.source, found.content[0].text), cite('https://evil.test', 'fake')]), text('. Гарного дня!'))
      },
    ],
    'Скільки коштує кур\'єр?',
  )
  assert.equal(result.text, 'Кур\'єром 140 грн [1]. Гарного дня!')
  assert.deepEqual(result.answers[0]!.sources.map((source) => source.url), [`${config.publicUrl}/help/delivery-uk#s2`])

  const [first, second] = requests
  assert.match(first!.beta, /server-side-fallback/)
  assert.equal(first!.body.fallbacks, 'default')
  const [toolResult] = second!.body.messages.at(-1)!.content
  assert.ok(toolResult.content.every((block: { type: string; citations: object }) => block.type === 'search_result' && block.citations))
  // The list only grows and hidden thinking goes back unchanged: the API rejects an edited history.
  assert.deepEqual(second!.body.messages.slice(0, first!.body.messages.length), first!.body.messages)
  assert.equal(second!.body.messages.at(-2)!.content[0].signature, 'sig')
  assert.equal(second!.body.system, first!.body.system)
})

test('an answer without a source is returned to the model once, then a person gets the chat', async () => {
  const fixed = await play([() => end(text('Two days.')), () => end(text('[no-source] Which city do you mean?'))], 'How long?')
  assert.equal(fixed.text, 'Which city do you mean?')
  const failed = await play([() => end(text('Two days.')), () => end(text('Really, two days.'))], 'How long?')
  assert.deepEqual([failed.status, failed.reason], ['waiting', 'no_answer'])
  assert.ok(!failed.text.includes('days'))
})

test('a hand-off stops the model, the operator gets a summary', async () => {
  const result = await play([() => use('handoff_to_human', { reason: 'needs_person' })], 'Скасуйте замовлення')
  assert.deepEqual([result.status, result.reason, result.summary], ['waiting', 'needs_person', 'Нотатка'])
  assert.equal(requests.length, 2)
})

test('a refusal, a cut answer and endless tool calls end with a person', async () => {
  assert.equal((await play([() => ({ stop_reason: 'refusal', content: [] })], 'question')).status, 'waiting')
  const loop = Array.from({ length: 10 }, (_, i) => () => use('search_knowledge_base', { query: 'x' }, `toolu_${i}`))
  assert.equal((await play(loop, 'question')).reason, 'no_answer')
  assert.equal(requests.filter((request) => request.body.tools).length, 6)
  const cut = await play([() => ({ stop_reason: 'max_tokens', content: [text('Half of')] })], 'question')
  assert.deepEqual([cut.text, cut.needs_reply], ['', true])
})

test('wrong tool input is explained to the model', async () => {
  await play(
    [
      () => use('get_order_status', { order_number: '10234', email: 'anna@example.test' }),
      (body) => {
        const [result] = body.messages.at(-1)!.content
        assert.equal(result.is_error, true)
        assert.match(result.content, /SV-12345/)
        return end(text('[no-source] What is the full number?'))
      },
    ],
    'Where is my order 10234? anna@example.test',
  )
})
