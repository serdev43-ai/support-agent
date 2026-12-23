import { computed, reactive } from 'vue'
import type { Message, Status } from '../shared/types'

const KEY = 'svitlyk-chat'

function storage(action: (store: Storage) => string | null | void) {
  try {
    return action(localStorage) ?? ''
  } catch {
    // Private mode: the chat works until the page is closed.
    return ''
  }
}

export type SendError = 'slow' | 'offline'

/** State of one conversation: sends, asks for news and starts again when the server has forgotten the chat. */
export function createChat(api: string, lang: () => string) {
  let token = storage((store) => store.getItem(KEY))
  let timer: ReturnType<typeof setTimeout> | undefined
  let open = false
  const state = reactive({
    messages: [] as Message[],
    status: 'bot' as Status,
    typing: false,
    sending: false,
    error: undefined as SendError | undefined,
    unread: 0,
  })

  async function request(path: string, method = 'GET', body?: object) {
    const response = await fetch(`${api}/api/chat${path}`, {
      method,
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    })
    if (response.status === 401) forget()
    if (!response.ok) throw Object.assign(new Error(response.statusText), { status: response.status })
    return response.status === 204 ? undefined : response.json()
  }

  function forget() {
    token = ''
    storage((store) => store.removeItem(KEY))
    state.messages = []
    state.status = 'bot'
    state.typing = false
  }

  async function start() {
    if (token) return
    token = (await request('', 'POST', { lang: lang() })).token
    storage((store) => store.setItem(KEY, token))
  }

  async function refresh() {
    clearTimeout(timer)
    if (!token) return
    try {
      const last = state.messages.at(-1)?.id ?? 0
      const news = await request(`/messages?after=${last}`)
      // Two requests can overlap, so a message that is already here is skipped.
      const fresh = (news.messages as Message[]).filter((message) => message.id > (state.messages.at(-1)?.id ?? 0))
      state.messages.push(...fresh)
      if (!open && last) state.unread += fresh.filter((message) => message.role !== 'customer').length
      state.status = news.status
      state.typing = news.typing
    } catch {
      // The next attempt will come.
    }
    schedule()
  }

  function schedule() {
    clearTimeout(timer)
    if (!token) return
    timer = setTimeout(refresh, state.typing ? 700 : open && !document.hidden ? 3000 : 20_000)
  }

  async function send(text: string) {
    state.sending = true
    state.error = undefined
    try {
      try {
        await start()
        await request('/messages', 'POST', { text })
      } catch (error) {
        if ((error as { status?: number }).status !== 401) throw error
        await start()
        await request('/messages', 'POST', { text })
      }
      await refresh()
      return true
    } catch (error) {
      state.error = (error as { status?: number }).status === 429 ? 'slow' : 'offline'
      return false
    } finally {
      state.sending = false
    }
  }

  async function rate(message: Message, value: 1 | -1) {
    const before = message.rating
    message.rating = value
    try {
      await request(`/messages/${message.id}/rating`, 'POST', { value })
      await refresh()
    } catch {
      message.rating = before
    }
  }

  async function callPerson() {
    try {
      await start()
      await request('/person', 'POST')
      await refresh()
    } catch {
      state.error = 'offline'
    }
  }

  function setOpen(value: boolean) {
    open = value
    if (open) state.unread = 0
    void refresh()
  }

  return {
    state,
    waitsForPerson: computed(() => state.status === 'waiting' || state.status === 'operator'),
    send,
    rate,
    callPerson,
    setOpen,
    refresh,
    stop: () => clearTimeout(timer),
  }
}
