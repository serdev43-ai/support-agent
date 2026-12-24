import { readdirSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/** The code of the server runs in the browser as it is. Only these files are replaced. */
const REPLACED = new Map(
  ['db.ts', 'auth.ts', 'kb/embed.ts', 'kb/search.ts'].map((name) => [path(`../server/src/${name}`), path(`./src/server/${name.split('/').pop()}`)]),
)
const replaceServerFiles: Plugin = {
  name: 'replace-server-files',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!source.endsWith('.ts') || !importer || importer.startsWith(path('./src/server/'))) return
    const found = await this.resolve(source, importer, { ...options, skipSelf: true })
    return found && REPLACED.get(found.id)
  },
}

/** GitHub Pages has no rewrite rules: every article gets a page, and uploaded articles open through 404.html. */
const staticPages: Plugin = {
  name: 'static-pages',
  apply: 'build',
  async closeBundle() {
    if (this.environment?.name !== 'client') return
    const out = path('./dist')
    await copyFile(`${out}/index.html`, `${out}/404.html`)
    for (const lang of ['uk', 'en']) {
      for (const name of readdirSync(path(`../kb/${lang}`))) {
        const folder = `${out}/help/${name.replace(/\.\w+$/, '')}-${lang}`
        await mkdir(folder, { recursive: true })
        await copyFile(`${out}/index.html`, `${folder}/index.html`)
      }
    }
  },
}

const stub = (name: string) => path(`./src/server/stubs/${name}.ts`)

export default defineConfig({
  base: '/support-agent/',
  publicDir: '../web/public',
  plugins: [replaceServerFiles, vue(), staticPages],
  define: { 'process.env': 'globalThis.demoEnv' },
  resolve: {
    alias: {
      'node:crypto': stub('crypto'),
      'node:fs/promises': stub('files'),
      'node:path': stub('files'),
      '@anthropic-ai/sdk': stub('anthropic'),
      fastify: stub('fastify'),
      '@fastify/cookie': stub('fastify'),
      '@fastify/cors': stub('fastify'),
      '@fastify/multipart': stub('fastify'),
      '@fastify/rate-limit': stub('fastify'),
    },
    // The files of ../server and ../web use the packages installed here.
    dedupe: ['node-html-parser', 'unpdf', 'vue', 'zod'],
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  server: { fs: { allow: ['..'] } },
  worker: { format: 'es', plugins: () => [replaceServerFiles] },
  build: { target: 'es2023', chunkSizeWarningLimit: 2000, rolldownOptions: { input: ['index.html', 'panel.html'] } },
  test: { environment: 'node', env: { PUBLIC_URL: 'http://localhost/support-agent' }, testTimeout: 60_000, hookTimeout: 60_000 },
})
