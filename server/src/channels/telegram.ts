import { Bot, GrammyError, InlineKeyboard } from 'grammy'
import { rate, receive, requestPerson } from '../agent/engine.ts'
import { MAX_MESSAGE, visible } from '../agent/guard.ts'
import type { Brain, Source } from '../agent/types.ts'
import { config } from '../config.ts'
import { row, rows } from '../db.ts'
import { detectLang, type Lang } from '../kb/text.ts'

const HELLO = `Вітаю! Я автоматичний помічник Svitlyk. Допоможу з доставкою, оплатою, поверненням, гарантією та вибором лампочок. Покликати людину: /operator

Hello! I am the automatic assistant of Svitlyk. I also speak English. To call a person: /operator`
const TEXT_ONLY = 'Поки що читаю тільки текст до 2000 символів. / I can read only text up to 2000 characters.'
const SLOW_DOWN = 'Забагато повідомлень. Зачекайте хвилину. / Too many messages. Please wait a minute.'
const PER_MINUTE = 12

async function conversationOf(chatId: number, name: string) {
  return (await row<{ id: string; lang: Lang }>(
    `INSERT INTO conversations (channel, external_id, customer) VALUES ('telegram', $1, $2)
     ON CONFLICT (channel, external_id) DO UPDATE SET customer = $2 RETURNING id, lang`,
    [String(chatId), name.slice(0, 100)],
  ))!
}

export function createBot(brain: Brain, token = config.telegramToken) {
  const bot = new Bot(token, { client: { apiRoot: config.telegramApi } })
  // In a group the bot would answer everyone and show orders to everyone.
  const chat = bot.chatType('private')
  const seen = new Map<number, number[]>()

  chat.command('start', (ctx) => ctx.reply(HELLO))
  chat.command('operator', async (ctx) => {
    await requestPerson((await conversationOf(ctx.chat.id, ctx.from.first_name)).id, 'customer_asked', brain)
  })
  chat.on('message:text', async (ctx) => {
    const now = Date.now()
    const recent = (seen.get(ctx.chat.id) ?? []).filter((time) => time > now - 60_000)
    seen.set(ctx.chat.id, [...recent, now])
    if (seen.size > 10_000) seen.clear()
    if (recent.length >= PER_MINUTE) return void (recent.length === PER_MINUTE && (await ctx.reply(SLOW_DOWN)))
    const { text } = ctx.message
    if (!visible(text) || text.length > MAX_MESSAGE) return void (await ctx.reply(TEXT_ONLY))
    const { id } = await conversationOf(ctx.chat.id, ctx.from.first_name)
    await receive(id, text, detectLang(text))
    await ctx.replyWithChatAction('typing').catch(() => {})
  })
  chat.on('message', (ctx) => ctx.reply(TEXT_ONLY))
  chat.callbackQuery(/^rate:(1|-1):(\d+)$/, async (ctx) => {
    const { id, lang } = await conversationOf(ctx.chat.id, ctx.from.first_name)
    await rate(id, Number(ctx.match[2]), Number(ctx.match[1]) as 1 | -1, brain)
    await ctx.answerCallbackQuery(lang === 'uk' ? 'Дякую за оцінку' : 'Thank you')
    await ctx.editMessageReplyMarkup().catch(() => {})
  })
  // An error in one message must not stop the bot.
  bot.catch(({ error }) => console.error('telegram:', (error as Error).message))
  return bot
}

type Outgoing = { id: number; chat: string; role: string; text: string; sources: Source[] }

/** Sends answers of the agent and of operators. A message is marked only after Telegram has accepted it. */
export async function deliver(bot: Bot) {
  const messages = await rows<Outgoing>(
    `SELECT m.id, c.external_id AS chat, m.role, m.text, m.sources FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE NOT m.delivered ORDER BY m.id LIMIT 20`,
  )
  const failed = new Set<string>()
  for (const { id, chat, role, text, sources } of messages) {
    // The order inside one chat matters.
    if (failed.has(chat)) continue
    const links = sources.map((source, index) => `[${index + 1}] ${source.title}: ${source.url}`).join('\n')
    const keyboard = role === 'agent' && sources.length ? new InlineKeyboard().text('👍', `rate:1:${id}`).text('👎', `rate:-1:${id}`) : undefined
    try {
      await bot.api.sendMessage(chat, links ? `${text}\n\n${links}` : text, { reply_markup: keyboard, link_preview_options: { is_disabled: true } })
    } catch (error) {
      // 400 and 403: the chat is gone or the customer blocked the bot. Anything else is tried again.
      if (!(error instanceof GrammyError) || ![400, 403].includes(error.error_code)) {
        console.error('telegram:', (error as Error).message)
        failed.add(chat)
        continue
      }
    }
    await rows('UPDATE messages SET delivered = true WHERE id = $1', [id])
  }
  return messages.length > 0 && failed.size === 0
}

export function startTelegram(brain: Brain) {
  const bot = createBot(brain)
  let running = true
  const receiving = (async () => {
    while (running) {
      try {
        await bot.start({ allowed_updates: ['message', 'callback_query'] })
      } catch (error) {
        // A wrong token or no network. The site keeps working.
        console.error('telegram:', (error as Error).message)
        await new Promise((resolve) => setTimeout(resolve, 15_000).unref())
      }
    }
  })()
  const sending = (async () => {
    while (running) {
      const busy = await deliver(bot).catch((error) => console.error('telegram:', (error as Error).message))
      if (!busy) await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  })()
  return async () => {
    running = false
    await bot.stop()
    await Promise.all([sending, Promise.race([receiving, new Promise((resolve) => setTimeout(resolve, 2000))])])
  }
}
