/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    globals: true,
    environment: 'happy-dom',
    // Playwright E2E specs run via `npx playwright test`, not vitest.
    exclude: ['node_modules', 'dist', 'tests/e2e/**'],
  },
})
