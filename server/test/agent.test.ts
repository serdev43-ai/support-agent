import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createBrain, processNext, rate, receive, requestPerson } from '../src/agent/engine.ts'
import { MockBrain } from '../src/agent/mock.ts'
import { handoffNotice, isOpen } from '../src/agent/texts.ts'
import type { Answer, Brain } from '../src/agent/types.ts'
import { config } from '../src/config.ts'
import { row, rows } from '../src/db.ts'
import { talk, useDatabase } from './helpers.ts'

const db = useDatabase()
before(db.start)
after(db.stop)
const brain = createBrain()
const fake = (answer: () => Promise<Partial<Answer>>, model = 'fake'): Brain => ({
  model,
  answer: async () => ({ text: '', sources: [], conversational: false, usage: { input: 10, output: 5 }, ...(await answer()) }),
  summarize: async () => ({ text: 'note', usage: { input: 1, output: 1 } }),
})

test('an answer comes from an article and links to it', async () => {
  const { answers, status } = await (await talk(brain)).say('Скільки коштує доставка кур\'єром?')
  assert.equal(status, 'bot')
  assert.equal(answers.length, 1)
  assert.match(answers[0]!.text, /140 грн/)
  assert.equal(answers[0]!.sources[0]!.url, `${config.publicUrl}/help/delivery-uk#s2`)
})

test('an unknown topic about the shop goes to a person with a summary', async () => {
  const chat = await talk(brain)
  await chat.say('Привіт!')
  const { status, reason, summary, answers } = await chat.say('Чи робите ви монтаж електрики?')
  assert.deepEqual([status, reason], ['waiting', 'no_answer'])
  assert.match(summary!, /монтаж електрики/)
  assert.equal(answers.at(-1)!.role, 'notice')
  // Now the person has the word: the agent stays silent.
  assert.deepEqual((await chat.say('А скільки коштує доставка?')).answers, [])
})

test('the order status needs the number and the email of the same order', async () => {
  const chat = await talk(brain)
  assert.match((await chat.say('Де моє замовлення SV-10234?')).text, /email/)
  assert.match((await chat.say('petro@example.test')).text, /Не знаходжу/)
  const found = await chat.say('ой, anna@example.test')
  assert.match(found.text, /SV-10234: в дорозі.*20450000010234/)
  assert.equal(found.status, 'bot')
})

test('a request to change an order explains the rule and calls a person', async () => {
  const { status, reason, answers } = await (await talk(brain)).say('Please cancel my order SV-10239')
  assert.deepEqual([status, reason], ['waiting', 'needs_person'])
  assert.match(answers[0]!.text, /Until an order is sent/)
  assert.match(answers[1]!.text, /Only a person/)
})

test('a ticket is saved, the third one in a day is not', async () => {
  const chat = await talk(brain)
  assert.match((await chat.say('Передзвоніть мені, будь ласка')).text, /звернення №\d+/)
  await chat.say('І ще раз передзвоніть')
  assert.equal((await chat.say('Передзвоніть!')).status, 'waiting')
  assert.equal((await row<{ count: number }>('SELECT count(*) AS count FROM tickets WHERE conversation_id = $1', [chat.id]))!.count, 2)
})

test('a request for a person works without a model, a question about people does not trigger it', async () => {
  const never = fake(async () => assert.fail('the model must not be called'))
  assert.equal((await (await talk(never)).say('Покличте оператора')).reason, 'customer_asked')
  assert.equal((await (await talk(brain)).say('Коли працюють оператори?')).status, 'bot')
})

test('two bad ratings call a person, a rating of a foreign message does nothing', async () => {
  const chat = await talk(brain)
  const first = (await chat.say('Яка гарантія на люстру?')).answers[0]!.id
  const second = (await chat.say('А на розумну лампочку яка гарантія?')).answers[0]!.id
  const other = await talk(brain)
  assert.equal(await rate(other.id, first, -1, brain), false)
  await rate(chat.id, first, -1, brain)
  assert.equal((await chat.state()).status, 'bot')
  await rate(chat.id, second, -1, brain)
  assert.deepEqual([(await chat.state()).status, (await chat.state()).reason], ['waiting', 'unhappy'])
})

test('a broken model is tried twice, then a person gets the conversation', async () => {
  let calls = 0
  const broken = fake(async () => {
    calls++
    throw new Error('no connection')
  })
  const chat = await talk(broken)
  await chat.say('Hello, a question')
  for (let i = 0; i < 2; i++) {
    await rows('UPDATE conversations SET locked_until = NULL WHERE id = $1', [chat.id])
    await processNext(broken)
  }
  assert.equal(calls, 2)
  assert.deepEqual([(await chat.state()).status, (await chat.state()).reason], ['waiting', 'failed'])
})

test('after the daily limit questions go to a person without a call to the model', async () => {
  await rows('DELETE FROM runs')
  config.llm.dailyTokens = 1
  const paid = fake(async () => ({ text: 'Hello!', conversational: true }))
  assert.equal((await (await talk(paid)).say('Hi')).text, 'Hello!')
  assert.equal((await (await talk(paid)).say('Hi')).reason, 'limit')
  config.llm.dailyTokens = 2_000_000
})

test('an answer without a source is not shown', async () => {
  const cases: [Partial<Answer>, string][] = [
    [{ text: 'Delivery takes two days.' }, 'waiting'],
    [{ text: 'Delivery costs 80 UAH.', conversational: true }, 'waiting'],
    [{ text: 'word '.repeat(100), conversational: true }, 'waiting'],
    [{ text: 'What is your order number? It looks like SV-12345.', conversational: true }, 'bot'],
  ]
  for (const [answer, expected] of cases) {
    const { status, text } = await (await talk(fake(async () => answer))).say('question')
    assert.equal(status, expected, answer.text)
    if (expected === 'waiting') assert.ok(!text.includes(answer.text!.trim()))
  }
})

test('an operator who takes the chat while the agent is thinking is not interrupted', async () => {
  const chat = await talk(brain)
  const slow = fake(async () => {
    await rows(`UPDATE conversations SET status = 'operator' WHERE id = $1`, [chat.id])
    return { text: 'Too late', conversational: true }
  })
  await receive(chat.id, 'hello', 'en')
  await processNext(slow)
  assert.equal((await rows(`SELECT 1 FROM messages WHERE conversation_id = $1 AND role = 'agent'`, [chat.id])).length, 0)
})

test('a message written while the agent is thinking gets its own answer', async () => {
  const chat = await talk(brain)
  let calls = 0
  const slow = fake(async () => {
    if (!calls++) await receive(chat.id, 'and one more', 'en')
    return { text: `Answer ${'x'.repeat(calls)}`, conversational: true }
  })
  await receive(chat.id, 'hello', 'en')
  while (await processNext(slow));
  assert.equal(calls, 2)
  assert.equal((await chat.state()).needs_reply, false)
})

test('one message is answered once even with several workers', async () => {
  let calls = 0
  const slow = fake(async () => {
    calls++
    await new Promise((resolve) => setTimeout(resolve, 50))
    return { text: 'Hi', conversational: true }
  })
  const chat = await talk(slow)
  await receive(chat.id, 'hello', 'en')
  await Promise.all([processNext(slow), processNext(slow), processNext(slow)])
  assert.equal(calls, 1)
})

test('a closed conversation starts again with the agent', async () => {
  const chat = await talk(brain)
  await requestPerson(chat.id, 'customer_asked', new MockBrain())
  await rows(`UPDATE conversations SET status = 'closed' WHERE id = $1`, [chat.id])
  const { status, text, summary } = await chat.say('Which base do I need for a bulb?')
  assert.deepEqual([status, summary], ['bot', null])
  assert.match(text, /E27/)
})

test('the notice depends on Kyiv time', () => {
  const day = new Date('2026-07-01T08:00:00Z')
  const night = new Date('2026-07-01T17:00:00Z')
  assert.deepEqual([isOpen(day), isOpen(night)], [true, false])
  assert.match(handoffNotice('uk', 'no_answer', night), /після 9:00/)
})
