<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, ApiError, me, type Me } from './api'
import DialogsView from './DialogsView.vue'
import DocumentsView from './DocumentsView.vue'
import { lang, t } from './i18n'
import LoginView from './LoginView.vue'
import StatsView from './StatsView.vue'
import TicketsView from './TicketsView.vue'

const TABS = ['dialogs', 'tickets', 'documents', 'stats'] as const
type Tab = (typeof TABS)[number]
const VIEWS = { dialogs: DialogsView, tickets: TicketsView, documents: DocumentsView, stats: StatsView }
const waiting = ref(0)
const offline = ref(false)

/** The address is #dialogs/<id>, so a page can be reloaded or sent to a colleague. */
const read = () => {
  const [tab = '', id = ''] = location.hash.slice(1).split('/')
  return { tab: (TABS as readonly string[]).includes(tab) ? (tab as Tab) : 'dialogs', id }
}
const place = ref(read())
addEventListener('hashchange', () => (place.value = read()))

async function load() {
  offline.value = false
  try {
    me.value = await api<Me>('/me')
  } catch (error) {
    offline.value = (error as ApiError).status !== 401
  }
}
/** Conversations report the number themselves. On other pages it is asked for here. */
async function count() {
  if (me.value && place.value.tab !== 'dialogs' && !document.hidden) {
    waiting.value = await api<{ waiting: number }>('/conversations?filter=waiting').then((data) => data.waiting, () => waiting.value)
  }
}
setInterval(count, 10_000)
async function logout() {
  await api('/logout', {}).catch(() => {})
  me.value = null
}
onMounted(() => load().then(count))
</script>

<template>
  <LoginView v-if="me === null" @done="load" />
  <div v-else-if="me" class="shell">
    <header class="bar">
      <strong><img src="/favicon.svg" alt="" width="26" height="26" /><span>{{ t.title }}</span></strong>
      <nav>
        <a v-for="tab in TABS" :key="tab" :href="`#${tab}`" :aria-current="place.tab === tab ? 'page' : undefined">{{ t[tab] }}<b v-if="tab === 'dialogs' && waiting">{{ waiting }}</b></a>
      </nav>
      <div>
        <button type="button" class="plain" @click="lang = lang === 'uk' ? 'en' : 'uk'">{{ t.other }}</button>
        <button type="button" class="plain" @click="logout">{{ t.logout }}</button>
      </div>
    </header>
    <component :is="VIEWS[place.tab]" :id="place.id" :me="me" @waiting="waiting = $event" />
  </div>
  <p v-else-if="offline" class="empty">{{ t.failed }} <button type="button" @click="load">↻</button></p>
</template>
