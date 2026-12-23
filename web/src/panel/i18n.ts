import { computed, ref, watchEffect } from 'vue'
import type { Lang } from '../shared/types'

const uk = {
  title: 'Підтримка Svitlyk', dialogs: 'Діалоги', tickets: 'Звернення', documents: 'База знань', stats: 'Показники', logout: 'Вийти', other: 'English',
  login: 'Увійти', email: 'Email', password: 'Пароль', wrong: 'Неправильний email або пароль', tooMany: 'Забагато спроб. Зачекайте хвилину.', demoLogin: 'Демо-доступ: operator@example.test, demo-password',
  failed: 'Немає зв\'язку з сервером. Спробуйте ще раз.', open: 'Активні', waiting: 'Потрібна людина', closed: 'Завершені', none: 'Тут порожньо.', noneWaiting: 'Ніхто не чекає на оператора.', choose: 'Оберіть діалог зі списку.',
  site: 'Сайт', telegram: 'Telegram', guest: 'Гість', s_bot: 'Відповідає агент', s_waiting: 'Чекає на людину', s_operator: 'Відповідаєте ви', s_closed: 'Завершено',
  customer: 'Клієнт', agent: 'Агент', operator: 'Оператор', take: 'Взяти собі', give: 'Повернути агенту', finish: 'Завершити', reply: 'Відповідь клієнту', send: 'Надіслати', sendHint: 'Після вашої відповіді агент мовчить, доки ви не повернете йому діалог.',
  summary: 'Коротко', actions: 'Дії агента', noActions: 'Агент ще нічого не робив.', back: 'До списку', good: 'Клієнту допомогло', bad: 'Клієнту не допомогло', suspicious: 'Схоже на спробу зламати агента', no_source: 'Без джерела: привітання або уточнення',
  search_knowledge_base: 'Пошук у базі знань', get_order_status: 'Статус замовлення', create_ticket: 'Нове звернення', handoff_to_human: 'Передача людині',
  r_customer_asked: 'Клієнт попросив оператора', r_no_answer: 'Немає відповіді в базі знань', r_needs_person: 'Потрібна дія людини', r_unhappy: 'Клієнт незадоволений', r_suspicious: 'Підозрілі повідомлення', r_limit: 'Вичерпано денний ліміт', r_failed: 'Агент не зміг відповісти',
  done: 'Виконано', reopen: 'Відкрити знову', toDialog: 'До діалогу',
  upload: 'Завантажити файл', uploadHint: '.md, .txt, .html або .pdf до 10 МБ', link: 'Або посилання на сторінку FAQ', add: 'Додати', hosts: 'Дозволені сайти', noHosts: 'Щоб додавати сторінки за посиланням, впишіть сайти в KB_IMPORT_HOSTS у файлі .env.',
  added: 'Додано', same: 'Цей документ уже є, змін немає', sections: 'розділів', remove: 'Видалити', removeAsk: 'Видалити документ? Агент більше не відповідатиме за ним.', cancel: 'Скасувати', held: 'Приховано від агента: текст схожий на команду для моделі', approve: 'Це звичайний текст, показати агенту',
  month: 'За останні 30 днів', conversations: 'Діалогів', escalated: 'Передано людині', helped: 'Відповідей допомогли', sourced: 'Відповідей із джерелом', rest: 'Решта: вітання, уточнення та статуси замовлень', speed: 'Половина відповідей швидша за', seconds: 'с', noRatings: 'оцінок ще немає', of: 'з', why: 'Чому передано людині', gaps: 'Чого бракує в базі знань', gapsHint: 'Питання, на які агент не знайшов відповіді. Додайте їх у документи.', tokens: 'Токенів сьогодні', mock: 'Режим без моделі: відповіді складають прості правила.',
}
const en: typeof uk = {
  title: 'Svitlyk support', dialogs: 'Conversations', tickets: 'Tickets', documents: 'Knowledge base', stats: 'Numbers', logout: 'Log out', other: 'Українська',
  login: 'Log in', email: 'Email', password: 'Password', wrong: 'Wrong email or password', tooMany: 'Too many attempts. Wait a minute.', demoLogin: 'Demo access: operator@example.test, demo-password',
  failed: 'No connection to the server. Try again.', open: 'Active', waiting: 'Needs a person', closed: 'Closed', none: 'Nothing here.', noneWaiting: 'Nobody is waiting for a person.', choose: 'Choose a conversation from the list.',
  site: 'Website', telegram: 'Telegram', guest: 'Guest', s_bot: 'The agent answers', s_waiting: 'Waits for a person', s_operator: 'You answer', s_closed: 'Closed',
  customer: 'Customer', agent: 'Agent', operator: 'Operator', take: 'Take over', give: 'Return to the agent', finish: 'Close', reply: 'Reply to the customer', send: 'Send', sendHint: 'After your reply the agent stays silent until you return the conversation.',
  summary: 'In short', actions: 'What the agent did', noActions: 'The agent has not done anything yet.', back: 'To the list', good: 'Helped the customer', bad: 'Did not help the customer', suspicious: 'Looks like an attack on the agent', no_source: 'No source: a greeting or a question',
  search_knowledge_base: 'Search in the knowledge base', get_order_status: 'Order status', create_ticket: 'New ticket', handoff_to_human: 'Handed to a person',
  r_customer_asked: 'The customer asked for a person', r_no_answer: 'No answer in the knowledge base', r_needs_person: 'Only a person can do it', r_unhappy: 'The customer is unhappy', r_suspicious: 'Suspicious messages', r_limit: 'The daily limit is used up', r_failed: 'The agent could not answer',
  done: 'Done', reopen: 'Open again', toDialog: 'To the conversation',
  upload: 'Upload a file', uploadHint: '.md, .txt, .html or .pdf up to 10 MB', link: 'Or a link to an FAQ page', add: 'Add', hosts: 'Allowed sites', noHosts: 'To add pages by link, list the sites in KB_IMPORT_HOSTS in the .env file.',
  added: 'Added', same: 'This document is already here, nothing changed', sections: 'sections', remove: 'Delete', removeAsk: 'Delete the document? The agent will no longer use it.', cancel: 'Cancel', held: 'Hidden from the agent: the text looks like a command for the model', approve: 'This is normal text, show it to the agent',
  month: 'Last 30 days', conversations: 'Conversations', escalated: 'Handed to a person', helped: 'Answers that helped', sourced: 'Answers with a source', rest: 'The rest: greetings, questions and order statuses', speed: 'Half of the answers are faster than', seconds: 's', noRatings: 'no ratings yet', of: 'of', why: 'Why they were handed over', gaps: 'What the knowledge base lacks', gapsHint: 'Questions without an answer. Add them to the documents.', tokens: 'Tokens today', mock: 'No model is used: simple rules write the answers.',
}

const read = () => {
  try {
    return localStorage.getItem('lang')
  } catch {
    return null
  }
}
export const lang = ref<Lang>(read() === 'en' ? 'en' : 'uk')
export const t = computed(() => (lang.value === 'uk' ? uk : en))
export const label = (key: string) => (t.value as Record<string, string>)[key] ?? key
watchEffect(() => {
  document.documentElement.lang = lang.value
  document.title = t.value.title
  try {
    localStorage.setItem('lang', lang.value)
  } catch {
    // Private mode.
  }
})

export function when(value: string) {
  const date = new Date(value)
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(lang.value === 'uk' ? 'uk-UA' : 'en-GB', today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
