<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, type ApiError, type Document } from './api'
import { helpPage } from '../shared/links'
import { t } from './i18n'

type Added = { title: string; chunks: number; quarantined: number; changed: boolean }
const documents = ref<Document[]>()
const hosts = ref<string[]>([])
const link = ref('')
const busy = ref(false)
const note = ref('')
const error = ref('')
const asking = ref<number>()

async function load() {
  const data = await api<{ documents: Document[]; importHosts: string[] }>('/documents')
  documents.value = data.documents
  hosts.value = data.importHosts
}
async function run(action: () => Promise<Added | void>) {
  busy.value = true
  note.value = error.value = ''
  try {
    const added = await action()
    if (added) note.value = added.changed ? `${t.value.added}: ${added.title}, ${added.chunks} ${t.value.sections}` : t.value.same
    await load()
  } catch (problem) {
    error.value = (problem as ApiError).message || t.value.failed
  } finally {
    busy.value = false
  }
}
function upload(event: Event) {
  const field = event.target as HTMLInputElement
  const file = field.files?.[0]
  if (!file) return
  const form = new FormData()
  form.append('file', file)
  void run(() => api<Added>('/documents', form)).then(() => (field.value = ''))
}
const importLink = () => run(async () => {
  const added = await api<Added>('/documents/link', { url: link.value })
  link.value = ''
  return added
})
const remove = (id: number) => run(() => api(`/documents/${id}`, undefined, 'DELETE'))
const approve = (id: number) => run(() => api(`/chunks/${id}/approve`, {}))
onMounted(() => run(async () => {}))
</script>

<template>
  <main class="page">
    <h1>{{ t.documents }}</h1>
    <div class="add">
      <div>
        <label class="file main" :class="{ off: busy }">{{ t.upload }}<input type="file" accept=".md,.txt,.html,.htm,.pdf" :disabled="busy" @change="upload" /></label>
        <small>{{ t.uploadHint }}</small>
      </div>
      <form v-if="hosts.length" @submit.prevent="importLink">
        <label>{{ t.link }}<input v-model="link" type="url" placeholder="https://" required /></label>
        <button type="submit" :disabled="busy">{{ t.add }}</button>
        <small>{{ t.hosts }}: {{ hosts.join(', ') }}</small>
      </form>
      <small v-else>{{ t.noHosts }}</small>
    </div>
    <p v-if="note" class="note" role="status">{{ note }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <ul class="rows">
      <li v-for="item in documents" :key="item.id">
        <div>
          <strong><a :href="item.url ?? helpPage(item.slug)" target="_blank" rel="noopener">{{ item.title }}</a></strong>
          <small>{{ item.kind.toUpperCase() }}, {{ item.lang === 'uk' ? 'українська' : 'English' }}, {{ item.chunks }} {{ t.sections }}</small>
          <div v-for="part in item.quarantined" :key="part.id" class="held">
            <strong>{{ t.held }}</strong>
            <p>{{ part.heading }}: {{ part.content }}</p>
            <button type="button" :disabled="busy" @click="approve(part.id)">{{ t.approve }}</button>
          </div>
        </div>
        <span v-if="asking === item.id" class="ask">
          {{ t.removeAsk }}
          <button type="button" class="danger" :disabled="busy" @click="remove(item.id)">{{ t.remove }}</button>
          <button type="button" @click="asking = undefined">{{ t.cancel }}</button>
        </span>
        <button v-else type="button" @click="asking = item.id">{{ t.remove }}</button>
      </li>
    </ul>
  </main>
</template>
