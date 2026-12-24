import type { Request, Response as Answer } from './server/worker.ts'
import './demo.css'

const CODE = 'https://github.com/serdev43-ai/support-agent'
const PANEL = document.title.includes('Підтримка')
const TEXTS = {
  uk: {
    starting: 'Запускаємо сервер і базу даних у вашому браузері. Перший раз це кілька секунд.',
    failed: 'Цей браузер не може запустити демо. Спробуйте свіжу версію Chrome, Firefox чи Safari.',
    shop: 'Демо в браузері: справжній код сервера і PostgreSQL працюють у цій вкладці. Відповідають безкоштовні правила, а не Claude, і пошук іде лише за словами. Напишіть у чат праворуч унизу.',
    panel: 'Демо в браузері: панель оператора. Дані вигадані й лишаються у вас. Напишіть щось у чаті магазину, і розмова з’явиться тут.',
    reset: 'Почати спочатку', toPanel: 'Панель оператора', toShop: 'Магазин і чат', code: 'Повна версія і код',
  },
  en: {
    starting: 'Starting the server and the database in your browser. The first time takes a few seconds.',
    failed: 'This browser cannot run the demo. Try a recent version of Chrome, Firefox or Safari.',
    shop: 'Browser demo: the real server code and PostgreSQL run in this tab. Free rules answer, not Claude, and the search looks only at words. Write to the chat at the bottom right.',
    panel: 'Browser demo: the panel of operators. The data is invented and stays with you. Write something in the chat of the shop, and the conversation appears here.',
    reset: 'Start again', toPanel: 'Operator panel', toShop: 'Shop and chat', code: 'Full version and code',
  },
}

const waiting = new Map<number, (answer: Answer) => void>()
let state: 'starting' | 'failed' | 'ready' = 'starting'
let last = 0

function connect(): Pick<MessagePort, 'postMessage'> {
  const receive = ({ data }: MessageEvent<Answer>) => {
    waiting.get(data.id)?.(data)
    waiting.delete(data.id)
  }
  const failed = () => {
    state = 'failed'
    render()
  }
  // One server for all tabs, so that the shop and the panel see the same conversations.
  if ('SharedWorker' in window) {
    const worker = new SharedWorker(new URL('./server/worker.ts', import.meta.url), { type: 'module', name: 'support-agent-demo' })
    worker.onerror = failed
    worker.port.onmessage = receive
    return worker.port
  }
  const worker = new Worker(new URL('./server/worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = failed
  worker.onmessage = receive
  return worker
}
const server = connect()

const ask = (call: Omit<Request, 'id'>) =>
  new Promise<Answer>((resolve) => {
    waiting.set(++last, resolve)
    server.postMessage({ id: last, ...call })
  })

/** Requests to /api go to the server in the worker. */
const network = window.fetch.bind(window)
window.fetch = async (input, init) => {
  if (typeof input !== 'string' || !input.startsWith('/api/')) return network(input, init)
  const file = init?.body instanceof FormData ? (init.body.get('file') as File) : undefined
  const { status, data } = await ask({
    method: init?.method ?? 'GET', url: input, headers: (init?.headers ?? {}) as Record<string, string>, file,
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  })
  return new Response(data === undefined ? null : JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
}

const bar = document.createElement('aside')
bar.className = 'demo-bar'
bar.setAttribute('role', 'status')
const about = document.createElement('span')
const reset = document.createElement('button')
reset.onclick = async () => {
  reset.disabled = true
  await ask({ method: 'POST', url: '/api/reset', headers: {} })
  try {
    localStorage.removeItem('svitlyk-chat')
  } catch {
    // Private mode.
  }
  location.reload()
}
const other = document.createElement('a')
other.href = PANEL ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}panel.html`
// Two tabs side by side show the work better. The server also keeps running while one of them is open.
other.target = '_blank'
const code = document.createElement('a')
code.href = CODE
bar.append(about, reset, other, code)
document.body.prepend(bar)

function render() {
  const t = TEXTS[document.documentElement.lang === 'en' ? 'en' : 'uk']
  about.textContent = state === 'ready' ? t[PANEL ? 'panel' : 'shop'] : t[state]
  reset.textContent = t.reset
  other.textContent = t[PANEL ? 'toShop' : 'toPanel']
  code.textContent = t.code
  bar.dataset.state = state
}
render()
new MutationObserver(render).observe(document.documentElement, { attributeFilter: ['lang'] })
void ask({ method: 'GET', url: '/api/health', headers: {} }).then(({ status }) => {
  state = status === 200 ? 'ready' : 'failed'
  render()
})
