<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { helpPage, HOME } from '../shared/links'
import type { Lang } from '../shared/types'

type Page = { title: string; lang: Lang; sections: { anchor: string; heading: string; content: string }[] }
type Item = { slug: string; title: string; lang: Lang }

const TEXTS = {
  uk: {
    demo: 'Вигаданий магазин: демонстрація автоматичної підтримки', help: 'Довідка', head: 'Світло, з яким хочеться бути вдома',
    lead: 'Лампи, LED-лампочки та розумне світло. Посуньте повзунок: так виглядає різниця між теплим і холодним світлом.', kelvin: 'Температура світла',
    products: 'Популярне', articles: 'Довідка', missing: 'Такої статті немає.', back: 'На головну', all: 'Усі статті', other: 'English', uah: 'грн',
    items: [['Підвіс Lumen', 'Абажур 38 см, цоколь E27', 1450], ['Лампа Desk Pro', 'Для робочого столу, 4000 K', 1890], ['Торшер Arc', 'Висота 165 см, дві лампочки', 2590], ['Svitlyk Smart', 'Розумна лампочка, 2200–6500 K', 590]],
  },
  en: {
    demo: 'A fictional shop: a demo of automatic support', help: 'Help', head: 'Light that makes you want to stay home',
    lead: 'Lamps, LED bulbs and smart light. Move the slider to see the difference between warm and cold light.', kelvin: 'Colour temperature',
    products: 'Popular', articles: 'Help', missing: 'There is no such article.', back: 'To the main page', all: 'All articles', other: 'Українська', uah: 'UAH',
    items: [['Lumen pendant', '38 cm shade, E27 base', 1450], ['Desk Pro lamp', 'For a desk, 4000 K', 1890], ['Arc floor lamp', '165 cm tall, two bulbs', 2590], ['Svitlyk Smart', 'Smart bulb, 2200–6500 K', 590]],
  },
} as const

const slug = decodeURIComponent(/^help\/([^/]+)/.exec(location.pathname.slice(HOME.length))?.[1] ?? '')
const stored = () => {
  try {
    return localStorage.getItem('lang')
  } catch {
    return null
  }
}
const lang = ref<Lang>((stored() ?? navigator.language).startsWith('en') ? 'en' : 'uk')
const t = computed(() => TEXTS[lang.value])
const kelvin = ref(2700)
const articles = ref<Item[]>([])
const page = ref<Page>()
const missing = ref(false)
const own = computed(() => articles.value.filter((item) => item.lang === lang.value))

/** From candle yellow to daylight blue. */
const light = computed(() => {
  const share = (kelvin.value - 2200) / 4300
  const mix = (from: number[], to: number[], part: number) => from.map((value, i) => Math.round(value + (to[i]! - value) * part))
  const color = share < 0.45 ? mix([255, 176, 84], [255, 240, 214], share / 0.45) : mix([255, 240, 214], [196, 220, 255], (share - 0.45) / 0.55)
  return `rgb(${color.join(' ')})`
})

function swap() {
  lang.value = lang.value === 'uk' ? 'en' : 'uk'
  try {
    localStorage.setItem('lang', lang.value)
  } catch {
    // Private mode.
  }
  // The same article exists in both languages.
  const twin = slug && articles.value.find((item) => item.slug === slug.replace(/-(uk|en)$/, `-${lang.value}`))
  if (twin) location.href = helpPage(twin.slug)
}
watch(lang, () => (document.documentElement.lang = lang.value), { immediate: true })

onMounted(async () => {
  const load = async (path: string) => {
    const response = await fetch(`/api/help/${path}`)
    if (!response.ok) throw new Error(response.statusText)
    return response.json()
  }
  void load('').then((items) => (articles.value = items)).catch(() => {})
  if (!slug) return
  try {
    page.value = await load(encodeURIComponent(slug))
    lang.value = page.value!.lang
    document.title = `${page.value!.title} | Svitlyk`
    await nextTick()
    // The article is loaded after the page, so the browser could not find the section by itself.
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' })
  } catch {
    missing.value = true
  }
})
const target = ref(location.hash.slice(1))
addEventListener('hashchange', () => (target.value = location.hash.slice(1)))
</script>

<template>
  <p class="demo">{{ t.demo }}</p>
  <header class="top">
    <a :href="HOME" class="logo"><img src="/favicon.svg" alt="" width="32" height="32" />Svitlyk</a>
    <nav>
      <a :href="slug ? `${HOME}#help` : '#help'">{{ t.help }}</a>
      <button type="button" @click="swap">{{ t.other }}</button>
    </nav>
  </header>

  <main v-if="slug" class="article">
    <template v-if="page">
      <a :href="`${HOME}#help`">{{ t.all }}</a>
      <h1>{{ page.title }}</h1>
      <section v-for="section in page.sections" :id="section.anchor" :key="section.anchor" :class="{ target: section.anchor === target }">
        <h2 v-if="section.heading !== page.title">{{ section.heading }}</h2>
        <p v-for="(block, index) in section.content.split('\n\n')" :key="index">{{ block }}</p>
      </section>
    </template>
    <p v-else-if="missing">{{ t.missing }} <a :href="HOME">{{ t.back }}</a></p>
  </main>

  <main v-else>
    <section class="hero" :style="{ '--glow': light }">
      <svg class="lamp" viewBox="0 0 240 150" aria-hidden="true">
        <path d="M120 0v62" /><path class="shade" d="M52 132a68 68 0 0 1 136 0z" /><path class="bulb" d="M102 134a18 18 0 0 0 36 0z" />
      </svg>
      <div class="beam" aria-hidden="true" />
      <div class="words">
        <h1>{{ t.head }}</h1>
        <p>{{ t.lead }}</p>
        <label>
          <span>{{ t.kelvin }}</span><output>{{ kelvin }} K</output>
          <input v-model.number="kelvin" type="range" min="2200" max="6500" step="100" />
        </label>
      </div>
    </section>
    <section class="block">
      <h2>{{ t.products }}</h2>
      <ul class="products">
        <li v-for="[name, about, price] in t.items" :key="name">
          <strong>{{ name }}</strong><span>{{ about }}</span><b>{{ price.toLocaleString(lang) }} {{ t.uah }}</b>
        </li>
      </ul>
    </section>
    <section id="help" class="block">
      <h2>{{ t.articles }}</h2>
      <ul class="articles">
        <li v-for="item in own" :key="item.slug"><a :href="helpPage(item.slug)">{{ item.title }}</a></li>
      </ul>
    </section>
  </main>
</template>
