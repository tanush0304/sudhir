// Playwright end-to-end tests (e2e/). Run with: npm run e2e
//
// Credentials: E2E_EMAIL / E2E_PASSWORD from the environment. If a .env.test
// file exists next to this config it is loaded into process.env at runtime
// (Node's process.loadEnvFile) -- its contents are never printed or logged.
// The app itself (vite dev server) reads its VITE_* settings as usual.
import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

if (existsSync(new URL('./.env.test', import.meta.url))) {
  process.loadEnvFile(new URL('./.env.test', import.meta.url))
}

const PORT = 5174

export default defineConfig({
  testDir: './e2e',
  // whole flow; each action / assertion gives up after 15 s so a missing
  // option or message fails fast instead of eating the whole budget
  timeout: 300_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    // No traces: they record every action's parameters, including the
    // password typed at login. Screenshot + error-context.md are enough.
    trace: 'off',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 } } }],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
