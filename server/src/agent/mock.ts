import { CONFIDENT, type Hit } from '../kb/search.ts'
import { terms, type Lang } from '../kb/text.ts'
import { looksLikeInjection } from './guard.ts'
import { REASON_NAMES } from './texts.ts'
import type { Order, Toolbox } from './tools.ts'
import { pending, type Answer, type Brain, type Reason, type Turn } from './types.ts'

/**
 * Free replacement of the model: rules instead of understanding. It quotes the found article word for word.
 * The search, the tools, the limits and the hand-off are the real ones.
 */
const usage = { input: 0, output: 0 }
const say = (text: string): Answer => ({ text, sources: [], conversational: true, usage })
const pass = (handoff: Reason): Answer => ({ text: '', sources: [], conversational: false, handoff, usage })

const GREETING = /^(привіт|вітаю|добр(ий|ого|а)\s+\S+|доброго|хай|здрастуйте|hi|hello|hey|good (morning|day|evening|afternoon))[\s!.,)]*$/iu
const THANKS = /^(дуже |щиро )?(дякую|спасибі|дякс|thanks|thank you|thx)( (вам|дуже|a lot|very much|so much))?[\s!.,)]*$/iu
const UNHAPPY = /(жах|обурен|ганьба|неприпустим|шахра|знущає|досить вже|не допомогло|ви не розумієте|terribl|awful|scam|ridiculous|unacceptable|useless|worst|did ?n.t help|fed up)/iu
const ORDER_STATUS = /(де (моє |моя |мій )?(замовлення|посилка|пакунок)|статус|відстежити|коли (прийде|приїде|привезуть)|where.{0,12}(order|parcel|package)|order status|track|when will.{0,25}(arrive|come|deliver))/iu
const ACTION = /(скасуй|скасувати (моє |це )?замовлення|відмін(іть|ити) (моє )?замовлення|(змін|поміня)(іть|яйте|ити) .{0,20}адрес|оформ(іть|ити) .{0,12}повернення|поверніть (мені )?гроші|cancel (my|the|this) order|change (the|my) .{0,12}address|(want|need|give me|get) .{0,12}refund|return my order)/iu
const TICKET = /(передзвон|зателефонуйте|залишити (заявку|скаргу)|створ(іть|ити) (заявку|тікет|звернення)|call me( back)?|leave a (request|complaint)|(open|create) a ticket)/iu
const ORDER = /\bSV-?\s?(\d{5})\b/giu
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g

const T = {
  uk: {
    hello: 'Вітаю! Я автоматичний помічник Svitlyk. Допоможу з доставкою, оплатою, поверненням, гарантією та вибором лампочок.',
    thanks: 'Будь ласка! Якщо буде ще питання, пишіть.',
    ask: 'Напишіть, будь ласка, номер замовлення (SV-12345) та email, на який його оформили.',
    askEmail: 'Напишіть, будь ласка, email, на який оформлене замовлення.',
    askNumber: 'Напишіть, будь ласка, номер замовлення. Він виглядає так: SV-12345.',
    missing: 'Не знаходжу замовлення з таким номером і email. Перевірте, будь ласка, обидва.',
    unrelated: 'З цим не допоможу. Я відповідаю на питання про магазин: доставку, оплату, повернення, гарантію та лампочки. Якщо потрібна людина, напишіть «оператор».',
    ticket: (id: number) => `Записав звернення №${id}. Команда відповість у цьому чаті.`,
    subject: 'Звернення з чату',
    date: 'uk-UA',
  },
  en: {
    hello: 'Hello! I am the automatic assistant of Svitlyk. I can help with delivery, payment, returns, warranty and choosing bulbs.',
    thanks: 'You are welcome! Write if you have another question.',
    ask: 'Please write the order number (SV-12345) and the email used for the order.',
    askEmail: 'Please write the email used for the order.',
    askNumber: 'Please write the order number. It looks like SV-12345.',
    missing: 'I cannot find an order with this number and email. Please check both.',
    unrelated: 'I cannot help with this. I answer questions about the shop: delivery, payment, returns, warranty and bulbs. If you need a person, write "operator".',
    ticket: (id: number) => `I have written down your request, number ${id}. The team will answer in this chat.`,
    subject: 'Request from the chat',
    date: 'en-GB',
  },
}

const STATUS: Record<string, Record<Lang, string>> = {
  new: { uk: 'прийняте, готуємо до відправлення', en: 'accepted, we are preparing it' },
  sent: { uk: 'в дорозі', en: 'on its way' },
  delivered: { uk: 'доставлене', en: 'delivered' },
  cancelled: { uk: 'скасоване', en: 'cancelled' },
}

function describe(order: Order, lang: Lang) {
  const date = order.delivery_date && new Date(order.delivery_date).toLocaleDateString(T[lang].date, { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const status = STATUS[order.status]?.[lang] ?? order.status
  const lines = lang === 'uk'
    ? [`Замовлення ${order.number}: ${status}.`, `Товари: ${order.items.join(', ')}.`]
    : [`Order ${order.number}: ${status}.`, `Items: ${order.items.join(', ')}.`]
  if (date && order.status !== 'cancelled') {
    const label = order.status === 'delivered' ? { uk: 'Дата доставки', en: 'Delivered on' } : { uk: 'Очікувана дата', en: 'Expected on' }
    lines.push(`${label[lang]}: ${date}.`)
  }
  if (order.tracking) lines.push(`${lang === 'uk' ? 'Номер відстеження' : 'Tracking number'}: ${order.tracking}.`)
  return lines.join(' ')
}

/** The whole section when it is short, otherwise the sentences with the most words from the question. */
function quote(hit: Hit, question: string) {
  if (hit.content.length <= 420) return hit.content
  const wanted = new Set(terms(question))
  const sentences = hit.content.split(/(?<=[.!?])\s+|\n+/).filter(Boolean)
  const best = sentences
    .map((text, index) => ({ text, index, common: terms(text).filter((word) => wanted.has(word)).length }))
    .sort((a, b) => b.common - a.common || a.index - b.index)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index)
  return best.map((sentence) => sentence.text).join(' ')
}

export class MockBrain implements Brain {
  readonly model = 'mock:1'

  async answer(turn: Turn, tools: Toolbox): Promise<Answer> {
    const text = pending(turn)
    const t = T[turn.lang]
    if (GREETING.test(text)) return say(t.hello)
    if (THANKS.test(text)) return say(t.thanks)
    if (looksLikeInjection(text)) return say(t.unrelated)
    if (UNHAPPY.test(text)) return this.hand('unhappy', tools)

    if (ACTION.test(text)) {
      const { answer } = await this.fromArticles(text, tools)
      return { ...(answer ?? pass('needs_person')), handoff: (await this.hand('needs_person', tools)).handoff }
    }
    if (TICKET.test(text)) {
      const result = await tools.run('create_ticket', { subject: t.subject, description: text.slice(0, 1000) })
      return result.ticket ? say(t.ticket(result.ticket)) : this.hand('needs_person', tools)
    }
    const order = await this.order(turn, text, tools)
    if (order) return order

    const { answer, unrelated } = await this.fromArticles(text, tools)
    if (answer) return answer
    // One polite refusal. A second question in a row without an answer goes to a person.
    const refused = turn.history.findLast((line) => line.role === 'agent')?.text === t.unrelated
    return unrelated && !refused ? say(t.unrelated) : this.hand('no_answer', tools)
  }

  private async fromArticles(text: string, tools: Toolbox): Promise<{ answer?: Answer; unrelated: boolean }> {
    const { hits = [] } = await tools.run('search_knowledge_base', { query: text.slice(0, 300) })
    const best = hits[0]
    if (!best || best.score < CONFIDENT) return { unrelated: !best || best.score < 0.25 }
    const found = quote(best, text)
    const sources = [{ title: best.heading, url: best.url, quote: found.slice(0, 300) }]
    return { answer: { text: `${found} [1]`, sources, conversational: false, usage }, unrelated: false }
  }

  private async order(turn: Turn, text: string, tools: Toolbox): Promise<Answer | undefined> {
    const t = T[turn.lang]
    const asked = turn.history.findLast((line) => line.role === 'agent')?.text
    const continues = [t.ask, t.askEmail, t.askNumber, t.missing].includes(asked ?? '')
    const has = (pattern: RegExp) => text.match(pattern) !== null
    if (!ORDER_STATUS.test(text) && !has(ORDER) && !(continues && has(EMAIL))) return undefined
    const said = turn.history.filter((line) => line.role === 'customer').map((line) => line.text).join('\n')
    const number = [...said.matchAll(ORDER)].at(-1)
    const email = said.match(EMAIL)?.at(-1)
    if (!number && !email) return say(t.ask)
    if (!number) return say(t.askNumber)
    if (!email) return say(t.askEmail)
    const result = await tools.run('get_order_status', { order_number: `SV-${number[1]}`, email })
    if (result.order) return say(describe(result.order, turn.lang))
    return result.ok && asked !== t.missing ? say(t.missing) : this.hand('no_answer', tools)
  }

  private async hand(reason: Reason, tools: Toolbox) {
    await tools.run('handoff_to_human', { reason })
    return pass(tools.handoff ?? reason)
  }

  async summarize(turn: Turn, reason: Reason) {
    const customer = turn.history.filter((line) => line.role === 'customer').map((line) => line.text.replace(/\s+/g, ' '))
    const short = (text = '') => (text.length > 140 ? `${text.slice(0, 137)}…` : text)
    const orders = [...new Set([...customer.join(' ').matchAll(ORDER)].map((match) => `SV-${match[1]}`))]
    const parts = [`Причина: ${REASON_NAMES[reason]}.`, `Останнє повідомлення: «${short(customer.at(-1))}».`]
    if (customer.length > 1) parts.push(`Почалося з: «${short(customer[0])}».`)
    if (orders.length) parts.push(`Замовлення: ${orders.join(', ')}.`)
    return { text: parts.join(' '), usage }
  }
}
