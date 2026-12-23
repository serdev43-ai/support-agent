<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import MessageText from '../shared/MessageText.vue'
import { api, type Conversation, type Row } from './api'
import { label, t, when } from './i18n'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ waiting: [count: number] }>()
const FILTERS = ['open', 'waiting', 'closed'] as const
const filter = ref<(typeof FILTERS)[number]>('open')
const list = ref<Row[]>()
const current = ref<Conversation>()
const draft = ref('')
const busy = ref(false)
const error = ref(false)
const thread = ref<HTMLElement>()
let timer: ReturnType<typeof setTimeout> | undefined
let stopped = false

const name = (item: { customer: string; id: string }) => item.customer || `${t.value.guest} ${item.id.slice(0, 4)}`
const canReply = computed(() => current.value && current.value.status !== 'closed')

async function refresh() {
  clearTimeout(timer)
  const { id } = props
  const wanted = filter.value
  try {
    const [rows, conversation] = await Promise.all([
      api<{ conversations: Row[]; waiting: number }>(`/conversations?filter=${wanted}`),
      id ? api<Conversation>(`/conversations/${id}`) : undefined,
    ])
    error.value = false
    emit('waiting', rows.waiting)
    // The operator could have opened something else while the answer was on its way.
    if (wanted === filter.value) list.value = rows.conversations
    if (id === props.id) {
      const grown = conversation?.messages.length !== current.value?.messages.length || conversation?.id !== current.value?.id
      current.value = conversation
      if (grown) {
        await nextTick()
        thread.value?.scrollTo({ top: thread.value.scrollHeight })
      }
    }
  } catch {
    error.value = true
  }
  clearTimeout(timer)
  if (!stopped) timer = setTimeout(refresh, document.hidden ? 15_000 : 3000)
}
async function act(path: string, body: object) {
  busy.value = true
  try {
    await api(`/conversations/${props.id}/${path}`, body)
    await refresh()
    return true
  } catch {
    error.value = true
    return false
  } finally {
    busy.value = false
  }
}
async function send() {
  if (draft.value.trim() && (await act('messages', { text: draft.value.trim() }))) draft.value = ''
}
function describe(tool: Conversation['tools'][number]) {
  const input = tool.input ?? {}
  return input.query ?? input.subject ?? (input.reason ? label(`r_${input.reason}`) : [input.order_number, input.email].filter(Boolean).join(', '))
}

watch(() => props.id, () => {
  if (current.value?.id !== props.id) current.value = undefined
  draft.value = ''
  void refresh()
}, { immediate: true })
watch(filter, refresh)
onBeforeUnmount(() => {
  stopped = true
  clearTimeout(timer)
})
</script>

<template>
  <main class="dialogs" :class="{ chosen: id }">
    <section class="side">
      <div class="filters" role="group">
        <button v-for="item in FILTERS" :key="item" type="button" :aria-pressed="filter === item" @click="filter = item">{{ t[item] }}</button>
      </div>
      <p v-if="error" class="error" role="alert">{{ t.failed }}</p>
      <p v-if="list && !list.length" class="empty">{{ filter === 'waiting' ? t.noneWaiting : t.none }}</p>
      <ul>
        <li v-for="item in list" :key="item.id">
          <a :href="`#dialogs/${item.id}`" :aria-current="item.id === id ? 'true' : undefined">
            <span class="line"><strong>{{ name(item) }}</strong><time>{{ when(item.at) }}</time></span>
            <span class="last">{{ item.last }}</span>
            <span class="line meta">
              <span class="state" :class="item.status">{{ item.status === 'waiting' && item.reason ? label(`r_${item.reason}`) : label(`s_${item.status}`) }}</span>
              <span>{{ item.channel === 'web' ? t.site : t.telegram }}</span>
            </span>
          </a>
        </li>
      </ul>
    </section>

    <p v-if="!id" class="empty wide">{{ t.choose }}</p>
    <template v-else-if="current">
      <section class="talk">
        <header>
          <a href="#dialogs" class="back">{{ t.back }}</a>
          <h1>{{ name(current) }}</h1>
          <span class="state" :class="current.status">{{ label(`s_${current.status}`) }}</span>
          <div class="buttons">
            <button v-if="current.status !== 'operator'" type="button" :disabled="busy" @click="act('status', { status: 'operator' })">{{ t.take }}</button>
            <button v-if="current.status !== 'bot'" type="button" :disabled="busy" @click="act('status', { status: 'bot' })">{{ t.give }}</button>
            <button v-if="current.status !== 'closed'" type="button" :disabled="busy" @click="act('status', { status: 'closed' })">{{ t.finish }}</button>
          </div>
        </header>
        <div v-if="current.summary" class="summary">
          <strong>{{ current.reason ? label(`r_${current.reason}`) : t.summary }}</strong>
          <p>{{ current.summary }}</p>
        </div>
        <div ref="thread" class="thread">
          <article v-for="message in current.messages" :key="message.id" :class="message.role">
            <p v-if="message.role === 'notice'">{{ message.text }}</p>
            <template v-else>
              <small>{{ t[message.role] }}, {{ when(message.at) }}</small>
              <MessageText class="bubble" :text="message.text" :sources="message.sources" />
              <small v-if="message.rating" :class="message.rating === 1 ? 'good' : 'bad'">{{ message.rating === 1 ? t.good : t.bad }}</small>
              <small v-for="flag in message.flags" :key="flag" :class="flag">{{ label(flag) }}</small>
            </template>
          </article>
        </div>
        <form v-if="canReply" @submit.prevent="send">
          <textarea v-model="draft" rows="2" maxlength="2000" :placeholder="t.reply" :aria-label="t.reply" @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(), send())" />
          <button type="submit" class="main" :disabled="busy || !draft.trim()">{{ t.send }}</button>
          <small v-if="current.status !== 'operator'">{{ t.sendHint }}</small>
        </form>
      </section>
      <aside>
        <template v-if="current.tickets.length">
          <h2>{{ t.tickets }}</h2>
          <p v-for="ticket in current.tickets" :key="ticket.id"><a href="#tickets">№{{ ticket.id }}</a> {{ ticket.subject }}</p>
        </template>
        <h2>{{ t.actions }}</h2>
        <p v-if="!current.tools.length" class="muted">{{ t.noActions }}</p>
        <ol>
          <li v-for="tool in current.tools" :key="tool.id"><strong>{{ label(tool.name) }}</strong><span>{{ describe(tool) }}</span></li>
        </ol>
      </aside>
    </template>
  </main>
</template>
