import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// Two pages: the demo shop with the help centre, and the panel of operators.
export default defineConfig({
  plugins: [vue()],
  build: { rolldownOptions: { input: ['index.html', 'panel.html'] } },
  server: { proxy: { '/api': 'http://localhost:8093', '/widget.js': 'http://localhost:8093' } },
  test: { environment: 'jsdom' },
})
