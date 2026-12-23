import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// One file without imports, so that any site can add it with a single <script> tag.
export default defineConfig({
  plugins: [vue()],
  define: { 'process.env.NODE_ENV': '"production"' },
  publicDir: false,
  build: {
    emptyOutDir: false,
    lib: { entry: 'src/widget/main.ts', formats: ['iife'], name: 'SupportWidget', fileName: () => 'widget.js' },
  },
})
