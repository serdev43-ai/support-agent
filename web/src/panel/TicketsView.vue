<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, type Ticket } from './api'
import { t, when } from './i18n'

const tickets = ref<Ticket[]>()
const error = ref(false)
async function load(action?: () => Promise<unknown>) {
  try {
    await action?.()
    tickets.value = await api<Ticket[]>('/tickets')
    error.value = false
  } catch {
    error.value = true
  }
}
const mark = (ticket: Ticket) => load(() => api(`/tickets/${ticket.id}/status`, { status: ticket.status === 'open' ? 'done' : 'open' }))
onMounted(() => load())
</script>

<template>
  <main class="page">
    <h1>{{ t.tickets }}</h1>
    <p v-if="error" class="error" role="alert">{{ t.failed }}</p>
    <p v-if="tickets && !tickets.length" class="empty">{{ t.none }}</p>
    <ul class="rows">
      <li v-for="ticket in tickets" :key="ticket.id" :class="{ faded: ticket.status === 'done' }">
        <div>
          <strong>№{{ ticket.id }}. {{ ticket.subject }}</strong>
          <p>{{ ticket.description }}</p>
          <small>{{ when(ticket.at) }}, <a :href="`#dialogs/${ticket.conversation_id}`">{{ t.toDialog }}</a></small>
        </div>
        <button type="button" @click="mark(ticket)">{{ ticket.status === 'open' ? t.done : t.reopen }}</button>
      </li>
    </ul>
  </main>
</template>
