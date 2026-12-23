<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { api, type Me, type Stats } from './api'
import { label, lang, t, when } from './i18n'

defineProps<{ me: Me }>()
const stats = ref<Stats>()
const error = ref(false)
onMounted(async () => {
  try {
    stats.value = await api<Stats>('/stats')
  } catch {
    error.value = true
  }
})
const share = (part: number, all: number) => (all ? `${Math.round((part / all) * 100)}%` : '–')
const most = computed(() => Math.max(1, ...(stats.value?.reasons.map((item) => item.count) ?? [])))
const seconds = (ms: number) => (ms / 1000).toLocaleString(lang.value, { maximumFractionDigits: ms < 1000 ? 2 : 1 })
</script>

<template>
  <main class="page">
    <h1>{{ t.stats }}</h1>
    <p v-if="error" class="error" role="alert">{{ t.failed }}</p>
    <template v-if="stats">
      <p class="muted">{{ t.month }}. <template v-if="me.model === 'mock'">{{ t.mock }}</template></p>
      <dl class="numbers">
        <div><dt>{{ t.conversations }}</dt><dd>{{ stats.conversations }}</dd></div>
        <div><dt>{{ t.escalated }}</dt><dd>{{ share(stats.escalated, stats.conversations) }}</dd><small>{{ stats.escalated }} {{ t.of }} {{ stats.conversations }}</small></div>
        <div><dt>{{ t.helped }}</dt><dd>{{ share(stats.good, stats.good + stats.bad) }}</dd><small>{{ stats.good + stats.bad ? `${stats.good} ${t.of} ${stats.good + stats.bad}` : t.noRatings }}</small></div>
        <div><dt>{{ t.sourced }}</dt><dd>{{ share(stats.sourced, stats.answers) }}</dd><small>{{ stats.sourced }} {{ t.of }} {{ stats.answers }}. {{ t.rest }}</small></div>
        <div v-if="stats.median_ms !== null && me.model !== 'mock'"><dt>{{ t.speed }}</dt><dd>{{ seconds(stats.median_ms) }} {{ t.seconds }}</dd></div>
        <div v-if="stats.tokens_today"><dt>{{ t.tokens }}</dt><dd>{{ stats.tokens_today.toLocaleString(lang) }}</dd></div>
      </dl>
      <div class="two">
        <section>
          <h2>{{ t.why }}</h2>
          <p v-if="!stats.reasons.length" class="muted">{{ t.none }}</p>
          <ul class="bars">
            <li v-for="item in stats.reasons" :key="item.reason"><span>{{ label(`r_${item.reason}`) }}</span><i :style="{ width: `${(item.count / most) * 100}%` }" /><b>{{ item.count }}</b></li>
          </ul>
        </section>
        <section>
          <h2>{{ t.gaps }}</h2>
          <p class="muted">{{ stats.gaps.length ? t.gapsHint : t.none }}</p>
          <ul class="gaps">
            <li v-for="gap in stats.gaps" :key="gap.id"><a :href="`#dialogs/${gap.id}`">{{ gap.question }}</a><time>{{ when(gap.at) }}</time></li>
          </ul>
        </section>
      </div>
    </template>
  </main>
</template>
