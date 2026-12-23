<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MessageText from '../shared/MessageText.vue'
import type { Lang } from '../shared/types'
import { createChat } from './chat'

const props = withDefaults(defineProps<{ api?: string; lang?: string }>(), { api: '', lang: 'uk' })
const TEXTS = {
  uk: {
    open: 'Відкрити чат підтримки', close: 'Закрити чат', title: 'Підтримка Svitlyk', bot: 'Автоматичний помічник', waiting: 'Чекаємо на оператора',
    operator: 'Відповідає оператор', closed: 'Розмову завершено', hello: 'Вітаю! Запитайте про доставку, оплату, повернення чи лампочки. Можу перевірити замовлення.',
    placeholder: 'Ваше питання', send: 'Надіслати', person: 'Покликати оператора', typing: 'Помічник пише', good: 'Відповідь допомогла', bad: 'Відповідь не допомогла',
    slow: 'Забагато повідомлень. Зачекайте хвилину.', offline: 'Повідомлення не надіслано. Перевірте інтернет і спробуйте ще раз.',
    ideas: ['Скільки коштує доставка?', 'Де моє замовлення?', 'Лампочка не бачить Wi-Fi'], customer: 'Ви', agent: 'Помічник',
  },
  en: {
    open: 'Open support chat', close: 'Close chat', title: 'Svitlyk support', bot: 'Automatic assistant', waiting: 'Waiting for a person',
    operator: 'A person is answering', closed: 'The chat is closed', hello: 'Hello! Ask about delivery, payment, returns or bulbs. I can also check an order.',
    placeholder: 'Your question', send: 'Send', person: 'Call a person', typing: 'The assistant is writing', good: 'The answer helped', bad: 'The answer did not help',
    slow: 'Too many messages. Please wait a minute.', offline: 'The message was not sent. Check the internet and try again.',
    ideas: ['How much is delivery?', 'Where is my order?', 'The bulb does not see Wi-Fi'], customer: 'You', agent: 'Assistant',
  },
}
const lang = computed<Lang>(() => (props.lang.startsWith('en') ? 'en' : 'uk'))
const t = computed(() => TEXTS[lang.value])
const { state, waitsForPerson, send, rate, callPerson, setOpen, refresh, stop } = createChat(props.api, () => lang.value)

const open = ref(false)
const draft = ref('')
const list = ref<HTMLElement>()
const field = ref<HTMLTextAreaElement>()
const launcher = ref<HTMLButtonElement>()

async function toggle(value: boolean) {
  open.value = value
  setOpen(value)
  await nextTick()
  if (value) field.value?.focus()
  else launcher.value?.focus()
}
async function submit(text = draft.value) {
  if (!text.trim() || state.sending) return
  if (await send(text.trim())) draft.value = ''
}
function onKey(event: KeyboardEvent) {
  // Enter that confirms a word in an input method must not send the message.
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  void submit()
}
watch(
  () => [state.messages.length, state.typing, open.value],
  async () => {
    await nextTick()
    list.value?.scrollTo({ top: list.value.scrollHeight })
  },
)
onMounted(refresh)
onBeforeUnmount(stop)
</script>

<template>
  <section v-if="open" class="window" role="dialog" :aria-label="t.title" @keydown.esc="toggle(false)">
    <header>
      <div>
        <strong>{{ t.title }}</strong>
        <small :class="state.status">{{ t[state.status] }}</small>
      </div>
      <button type="button" class="icon" :aria-label="t.close" @click="toggle(false)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </header>

    <div ref="list" class="list" aria-live="polite">
      <p class="agent bubble">{{ t.hello }}</p>
      <div v-if="!state.messages.length" class="ideas">
        <button v-for="idea in t.ideas" :key="idea" type="button" :disabled="state.sending" @click="submit(idea)">{{ idea }}</button>
      </div>
      <div v-for="message in state.messages" :key="message.id" class="row" :class="message.role">
        <p v-if="message.role === 'notice'" class="notice">{{ message.text }}</p>
        <template v-else>
          <MessageText class="bubble" :class="message.role" :text="message.text" :sources="message.sources" />
          <div v-if="message.role === 'agent' && message.sources.length" class="rating">
            <button type="button" :aria-label="t.good" :aria-pressed="message.rating === 1" @click="rate(message, 1)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11v9H4v-9zM7 11l4-7c1.5 0 2.4 1.2 2 2.7L12.300 10H19a1.500 1.500 0 0 1 1.500 1.900l-1.700 6.600a2 2 0 0 1-2 1.500H7" /></svg>
            </button>
            <button type="button" class="down" :aria-label="t.bad" :aria-pressed="message.rating === -1" @click="rate(message, -1)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11v9H4v-9zM7 11l4-7c1.500 0 2.400 1.200 2 2.700L12.300 10H19a1.500 1.500 0 0 1 1.500 1.900l-1.700 6.600a2 2 0 0 1-2 1.500H7" /></svg>
            </button>
          </div>
        </template>
      </div>
      <p v-if="state.typing" class="typing" role="status" :aria-label="t.typing"><i /><i /><i /></p>
    </div>

    <p v-if="state.error" class="error" role="alert">{{ t[state.error] }}</p>
    <form @submit.prevent="submit()">
      <textarea ref="field" v-model="draft" rows="1" maxlength="2000" :placeholder="t.placeholder" :aria-label="t.placeholder" @keydown="onKey" />
      <button type="submit" class="send" :disabled="!draft.trim() || state.sending" :aria-label="t.send">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7" /></svg>
      </button>
    </form>
    <button v-if="!waitsForPerson" type="button" class="person" @click="callPerson">{{ t.person }}</button>
  </section>

  <button v-else ref="launcher" type="button" class="launcher" :aria-label="t.open" @click="toggle(true)">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H10l-5 4v-4H4z" /></svg>
    <b v-if="state.unread">{{ state.unread }}</b>
  </button>
</template>

<style>
:host { --ink: #231c14; --paper: #fffdf9; --soft: #f4ede1; --line: #e2d7c5; --muted: #6d6152; --light: #ffb84d; position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; font: 15px/1.45 system-ui, sans-serif; color: var(--ink); }
* { box-sizing: border-box; }
button { font: inherit; color: inherit; cursor: pointer; }
button:disabled { cursor: default; opacity: 0.45; }
:focus-visible { outline: 2px solid #b36b00; outline-offset: 2px; }
svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; display: block; }
.launcher { position: relative; width: 58px; height: 58px; border: 0; border-radius: 50%; background: var(--ink); color: var(--light); display: grid; place-items: center; box-shadow: 0 6px 20px rgb(35 28 20 / 0.3); }
.launcher svg { width: 26px; height: 26px; }
.launcher b { position: absolute; top: -2px; right: -2px; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px; background: var(--light); color: var(--ink); font-size: 13px; line-height: 22px; }
.window { width: min(380px, calc(100vw - 24px)); height: min(600px, calc(100dvh - 40px)); display: flex; flex-direction: column; background: var(--paper); border-radius: 14px; overflow: hidden; box-shadow: 0 12px 44px rgb(35 28 20 / 0.32); }
header { display: flex; justify-content: space-between; align-items: center; padding: 12px 10px 12px 16px; background: var(--ink); color: #fff8ec; }
header strong, header small { display: block; }
header small { color: #d5c7b1; }
header small.waiting, header small.operator { color: var(--light); }
.icon { width: 40px; height: 40px; display: grid; place-items: center; border: 0; background: none; border-radius: 8px; }
header :focus-visible { outline-color: var(--light); }
.list { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.row { display: flex; flex-direction: column; align-items: flex-start; }
.row.customer { align-items: flex-end; }
.bubble { margin: 0; max-width: 88%; padding: 9px 13px; border-radius: 12px; background: var(--soft); white-space: pre-line; overflow-wrap: anywhere; }
.bubble.agent { border-bottom-left-radius: 3px; align-self: flex-start; }
.bubble.customer { background: var(--ink); color: #fff8ec; border-bottom-right-radius: 3px; }
.bubble.operator { background: #ffe9c4; border-bottom-left-radius: 3px; }
.bubble a { color: inherit; }
.bubble sup a { text-decoration: none; font-weight: 600; padding: 0 2px; color: #8a5200; }
.bubble .sources { margin: 8px 0 0; padding: 7px 0 0; border-top: 1px solid var(--line); list-style: none; font-size: 13px; color: var(--muted); }
.notice { align-self: center; max-width: 92%; margin: 4px 0; text-align: center; font-size: 13px; color: var(--muted); }
.ideas { display: flex; flex-wrap: wrap; gap: 8px; }
.ideas button { min-height: 36px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 18px; background: none; text-align: left; }
.ideas button:hover:enabled { border-color: var(--ink); }
.rating { display: flex; gap: 2px; margin-top: 2px; color: var(--muted); }
.rating button { width: 32px; height: 32px; display: grid; place-items: center; border: 0; border-radius: 8px; background: none; }
.rating button:hover { background: var(--soft); }
.rating button[aria-pressed='true'] { color: var(--ink); }
.rating button[aria-pressed='true'] svg { fill: var(--light); }
.rating svg { width: 17px; height: 17px; }
.rating .down svg { transform: rotate(180deg); }
.typing { margin: 0; padding: 14px 13px; border-radius: 12px; background: var(--soft); align-self: flex-start; display: flex; gap: 4px; }
.typing i { width: 6px; height: 6px; border-radius: 50%; background: var(--muted); animation: blink 1.2s infinite; }
.typing i:nth-child(2) { animation-delay: 0.2s; }
.typing i:nth-child(3) { animation-delay: 0.4s; }
@keyframes blink { 0%, 60%, 100% { opacity: 0.3; } 30% { opacity: 1; } }
.error { margin: 0; padding: 8px 16px; background: #fde8e2; color: #8f2410; font-size: 14px; }
form { display: flex; align-items: flex-end; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--line); }
textarea { flex: 1; field-sizing: content; min-height: 42px; max-height: 120px; padding: 10px 12px; border: 1px solid #9c8e79; border-radius: 10px; background: #fff; color: inherit; font: inherit; font-size: 16px; line-height: 20px; resize: none; }
.send { width: 42px; height: 42px; flex: none; display: grid; place-items: center; border: 0; border-radius: 10px; background: var(--ink); color: var(--light); }
.person { min-height: 40px; border: 0; background: none; color: var(--muted); font-size: 14px; text-decoration: underline; text-underline-offset: 3px; padding-bottom: 8px; }
.person:hover { color: var(--ink); }
@media (max-width: 480px) {
  :host { right: 12px; bottom: 12px; }
  .window { height: calc(100dvh - 24px); }
}
@media (prefers-reduced-motion: reduce) { .typing i { animation: none; opacity: 0.6; } }
</style>
