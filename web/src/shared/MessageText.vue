<script setup lang="ts">
import { computed } from 'vue'
import { parts, safeUrl } from './text'
import type { Source } from './types'

const props = defineProps<{ text: string; sources: Source[] }>()
const pieces = computed(() => parts(props.text, props.sources))
</script>

<template>
  <!-- Always plain text: whatever the model writes, it cannot add HTML or a link of its own. -->
  <div>
    <template v-for="(piece, index) in pieces" :key="index">
      <sup v-if="'mark' in piece"><a :href="safeUrl(piece.source.url)" target="_blank" rel="noopener" :title="piece.source.quote">{{ piece.mark }}</a></sup>
      <template v-else>{{ piece.text }}</template>
    </template>
    <ol v-if="sources.length" class="sources">
      <li v-for="(source, index) in sources" :key="source.url">{{ index + 1 }}. <a :href="safeUrl(source.url)" target="_blank" rel="noopener">{{ source.title }}</a></li>
    </ol>
  </div>
</template>
