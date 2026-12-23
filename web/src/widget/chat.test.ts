import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createChat } from './chat'

type Reply = { status?: number; body?: object }
let calls: { path: string; method: string; token?: string; body?: Record<string, unknown> }[]
let answer: (path: string, method: string) => Reply

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  calls = []
  vi.stubGlobal('fetch', async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    const path = url.replace('/api/chat', '')
    calls.push({ path, method: init.method, token: init.headers.authorization, body: init.body ? JSON.parse(init.body) : undefined })
    const { status = 200, body } = answer(path, init.method)
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const message = (id: number, role: string) => ({ id, role, text: `m${id}`, sources: [], rating: null, at: '' })

test('the first message creates a chat, the answer arrives later without repeats', async () => {
  let messages = [message(1, 'customer')]
  let typing = true
  answer = (path, method) => {
    if (path === '') return { status: 201, body: { token: 'secret' } }
    if (method === 'POST') return { status: 202, body: { id: 1 } }
    return { body: { messages, status: 'bot', typing } }
  }
  const chat = createChat('', () => 'uk')
  expect(await chat.send('Привіт')).toBe(true)
  expect(calls.map((call) => call.token)).toEqual([undefined, 'Bearer secret', 'Bearer secret'])
  expect(chat.state.typing).toBe(true)
  messages = [message(1, 'customer'), message(2, 'agent')]
  typing = false
  await vi.advanceTimersByTimeAsync(700)
  expect(calls.at(-1)!.path).toBe('/messages?after=1')
  expect(chat.state.messages.map((item) => item.id)).toEqual([1, 2])
  // The window is closed, so the visitor sees a counter.
  expect(chat.state.unread).toBe(1)
  chat.stop()
})

test('when the server has forgotten the chat, a new one starts and the message is not lost', async () => {
  localStorage.setItem('svitlyk-chat', 'old')
  answer = (path, method) => {
    if (path === '') return { status: 201, body: { token: 'new' } }
    if (method === 'POST') return calls.at(-1)!.token === 'Bearer old' ? { status: 401 } : { status: 202 }
    return { body: { messages: [], status: 'bot', typing: false } }
  }
  const chat = createChat('', () => 'uk')
  expect(await chat.send('Привіт')).toBe(true)
  expect(calls.filter((call) => call.path === '/messages' && call.token === 'Bearer new')).toHaveLength(1)
  expect(localStorage.getItem('svitlyk-chat')).toBe('new')
  chat.stop()
})

test('a limit and a lost connection are different errors, the text stays in the field', async () => {
  answer = (path) => (path === '' ? { status: 201, body: { token: 'x' } } : { status: 429 })
  const chat = createChat('', () => 'uk')
  expect(await chat.send('a')).toBe(false)
  expect(chat.state.error).toBe('slow')
  vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')))
  await chat.send('a')
  expect(chat.state.error).toBe('offline')
  chat.stop()
})
