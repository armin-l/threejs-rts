/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // #44: vendor chunks so the big, slow-moving libs (three, react)
        // cache independently of app code — every app-only change then
        // ships a small diff instead of re-downloading ~1 MB.
        manualChunks: {
          three: ['three'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    // Playwright E2E specs run via `npx playwright test`, not vitest.
    exclude: ['node_modules', 'dist', 'tests/e2e/**'],
  },
})
