import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import type { Bot } from 'grammy'
import { createBrain, processNext } from '../src/agent/engine.ts'
import { createBot, deliver } from '../src/channels/telegram.ts'
import { config } from '../src/config.ts'
import { row, rows } from '../src/db.ts'
import { useDatabase } from './helpers.ts'

/** A local copy of the Telegram API: the real library talks to it, nothing leaves the computer. */
const db = useDatabase()
const brain = createBrain()
let server: Server
let bot: Bot
let sent: { method: string; body: Record<string, any> }[] = [] // eslint-disable-line @typescript-eslint/no-explicit-any
let status = 200
before(async () => {
  await db.start()
  server = createServer(async (request, response) => {
    let text = ''
    for await (const part of request) text += part
    const method = request.url!.split('/').pop()!
    const result = method === 'getMe' ? { id: 1, is_bot: true, first_name: 'Bot', username: 'svitlyk_bot' } : { message_id: 1 }
    if (method !== 'getMe') sent.push({ method, body: JSON.parse(text || '{}') })
    const ok = method === 'getMe' || status === 200
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(ok ? { ok, result } : { ok, error_code: status, description: 'error' }))
  }).listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  config.telegramApi = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  bot = createBot(brain, '1:test')
  await bot.init()
})
after(async () => {
  server.close()
  await db.stop()
})

let update = 1
const message = (id: number, text?: string, type = 'private') =>
  bot.handleUpdate({
    update_id: update++,
    message: { message_id: update, date: 1, chat: { id, type, first_name: 'Anna' }, from: { id, is_bot: false, first_name: 'Anna' }, ...(text ? { text } : { sticker: {} }),
      ...(text?.startsWith('/') && { entities: [{ type: 'bot_command', offset: 0, length: text.length }] }) },
  } as never)
const flush = async () => {
  while (await processNext(brain));
  while (await deliver(bot));
  const messages = sent.filter((item) => item.method === 'sendMessage').map((item) => item.body)
  sent = []
  return messages
}

test('an answer in Telegram has a link to the source and rating buttons', async () => {
  await message(1, 'Скільки коштує доставка кур\'єром?')
  const [answer] = await flush()
  assert.match(answer!.text, new RegExp(`140 грн[\\s\\S]*\\[1\\] Вартість доставки: ${config.publicUrl}/help/delivery-uk#s2`))
  const [[good, bad]] = answer!.reply_markup.inline_keyboard
  await bot.handleUpdate({
    update_id: update++,
    callback_query: { id: '1', chat_instance: '1', from: { id: 1, is_bot: false, first_name: 'Anna' }, data: bad.callback_data, message: { message_id: 1, date: 1, chat: { id: 1, type: 'private', first_name: 'Anna' } } },
  } as never)
  assert.match(good.callback_data, /^rate:1:/)
  assert.equal((await row<{ rating: number }>(`SELECT rating FROM messages WHERE role = 'agent'`))!.rating, -1)
  assert.deepEqual(await flush(), [])
})

test('/operator calls a person, the reply of the operator reaches the chat', async () => {
  await message(2, 'Привіт')
  await flush()
  await message(2, '/operator')
  assert.match((await flush())[0]!.text, /Передаю розмову оператору/)
  assert.equal((await row<{ status: string }>(`SELECT status FROM conversations WHERE external_id = '2'`))!.status, 'waiting')
})

test('a failed delivery is repeated, a blocked bot is not', async () => {
  await message(3, 'Привіт')
  status = 500
  while (await processNext(brain));
  assert.equal(await deliver(bot), false)
  assert.equal((await rows('SELECT 1 FROM messages WHERE NOT delivered')).length, 1)
  status = 403
  await deliver(bot)
  assert.equal((await rows('SELECT 1 FROM messages WHERE NOT delivered')).length, 0)
  status = 200
  sent = []
})

test('groups are ignored, stickers and floods get a short reply', async () => {
  await message(4, 'Привіт', 'group')
  assert.deepEqual(await flush(), [])
  await message(5)
  assert.match((await flush())[0]!.text, /тільки текст/)
  for (let i = 0; i < 15; i++) await message(6, 'Привіт')
  assert.equal((await rows(`SELECT 1 FROM messages m JOIN conversations c ON c.id = conversation_id WHERE external_id = '6' AND role = 'customer'`)).length, 12)
})
