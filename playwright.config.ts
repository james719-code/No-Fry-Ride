import { defineConfig } from '@playwright/test'

// Runs the production build in the Edge browser that ships with Windows. Set E2E_CHANNEL to use another.
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  timeout: 45_000,
  workers: 2,
  fullyParallel: true,
  use: {
    baseURL: 'http://localhost:5290',
    channel: process.env.E2E_CHANNEL ?? 'msedge',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'npx vite build --outDir .e2e-dist --emptyOutDir && npx vite preview --outDir .e2e-dist --port 5290 --strictPort',
    port: 5290,
    timeout: 60_000,
    reuseExistingServer: false,
  },
})
