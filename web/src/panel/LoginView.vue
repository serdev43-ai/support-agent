<script setup lang="ts">
import { ref } from 'vue'
import { api, ApiError } from './api'
import { lang, t } from './i18n'

const emit = defineEmits<{ done: [] }>()
// The demo in the browser has nothing to protect, see demo/.
const demo = import.meta.env.MODE === 'demo'
const email = ref(demo ? 'operator@example.test' : '')
const password = ref(demo ? 'demo-password' : '')
const error = ref<'wrong' | 'tooMany' | 'failed'>()
const busy = ref(false)
const local = demo || ['localhost', '127.0.0.1'].includes(location.hostname)

async function submit() {
  busy.value = true
  error.value = undefined
  try {
    await api('/login', { email: email.value, password: password.value })
    emit('done')
  } catch (problem) {
    const { status } = problem as ApiError
    error.value = status === 401 ? 'wrong' : status === 429 ? 'tooMany' : 'failed'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="login">
    <form @submit.prevent="submit">
      <img src="/favicon.svg" alt="" width="44" height="44" />
      <h1>{{ t.title }}</h1>
      <label>{{ t.email }}<input v-model="email" type="email" autocomplete="username" required /></label>
      <label>{{ t.password }}<input v-model="password" type="password" autocomplete="current-password" required /></label>
      <p v-if="error" class="error" role="alert">{{ t[error] }}</p>
      <button type="submit" class="main" :disabled="busy">{{ t.login }}</button>
      <p v-if="local" class="hint">{{ t.demoLogin }}</p>
      <button type="button" class="plain" @click="lang = lang === 'uk' ? 'en' : 'uk'">{{ t.other }}</button>
    </form>
  </main>
</template>
