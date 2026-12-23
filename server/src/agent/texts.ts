import type { Lang } from '../kb/text.ts'
import type { Reason } from './types.ts'

const OPEN = 9
const CLOSE = 20

/** Operators work from 9:00 to 20:00 Kyiv time, see kb/uk/faq.html. */
export function isOpen(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Kyiv' }).format(now))
  return hour >= OPEN && hour < CLOSE
}

export function handoffNotice(lang: Lang, reason: Reason, now = new Date()) {
  const when = isOpen(now)
    ? { uk: 'Відповідь прийде в цей чат.', en: 'The answer will come to this chat.' }
    : { uk: `Зараз оператори не працюють. Відповідь прийде в цей чат після ${OPEN}:00.`, en: `Our team is offline now. The answer will come to this chat after ${OPEN}:00.` }
  const why = {
    uk: {
      no_answer: 'Не маю точної відповіді, тому передаю розмову оператору.',
      needs_person: 'Це може зробити тільки оператор. Передаю йому розмову.',
      unhappy: 'Перепрошую за незручності. Передаю розмову оператору.',
    },
    en: {
      no_answer: 'I do not have an exact answer, so I am passing this chat to a person.',
      needs_person: 'Only a person from our team can do this. I am passing this chat on.',
      unhappy: 'I am sorry about the trouble. I am passing this chat to a person.',
    },
  }[lang]
  const other = { uk: 'Передаю розмову оператору.', en: 'I am passing this chat to a person.' }[lang]
  return `${reason in why ? why[reason as keyof typeof why] : other} ${when[lang]}`
}

export const REASON_NAMES: Record<Reason, string> = {
  customer_asked: 'клієнт попросив оператора',
  no_answer: 'немає відповіді в базі знань',
  needs_person: 'потрібна дія людини',
  unhappy: 'клієнт незадоволений',
  suspicious: 'підозрілі повідомлення',
  limit: 'вичерпано денний ліміт моделі',
  failed: 'агент не зміг відповісти',
}

export const STATUS_NOTICES: Record<'operator' | 'bot' | 'closed', Record<Lang, string>> = {
  operator: { uk: 'До розмови приєднався оператор.', en: 'A person from our team has joined the chat.' },
  bot: { uk: 'Вам знову відповідає автоматичний помічник.', en: 'The automatic assistant is answering again.' },
  closed: { uk: 'Розмову завершено. Якщо буде ще питання, просто напишіть.', en: 'The chat is closed. If you have another question, just write.' },
}
