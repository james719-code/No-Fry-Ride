import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { mapFiles } from './build/mapFiles.ts'

export default defineConfig({
  // Each checkout keeps its own cache, because the worktrees share one node_modules folder.
  cacheDir: '.vite',
  // Map data changes in bulk during a data build, and worker checkouts are separate apps.
  server: { watch: { ignored: ['**/public/map/**', '**/data/**', '**/.agy/**', '**/.e2e-dist/**', '**/.vite/**', '**/.look/**'] } },
  plugins: [react(), tailwindcss(), mapFiles()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  worker: { format: 'es' },
  build: { rolldownOptions: { input: { landing: 'index.html', plan: 'plan/index.html' } } },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], environment: 'node' },
})
