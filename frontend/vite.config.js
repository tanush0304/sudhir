import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // tests never reach the network -- see src/test/noNetwork.js
    setupFiles: ['./src/test/noNetwork.js'],
    // e2e/ = Playwright (npm run e2e), not Vitest
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
