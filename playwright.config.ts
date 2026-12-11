import { defineConfig } from '@playwright/test'

// Playwright's own Chromium download needs ~500 MB. On constrained hosts,
// point PLAYWRIGHT_CHROMIUM_PATH at any existing Chrome for Testing binary
// instead (e.g. /opt/hermes/tools/chromium-*/chrome-linux64/chrome).
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  // #73: CI runners are slower and noisier than local dev — two retries absorb
  // transient flakes (frame timing, resource contention) without hiding real
  // regressions locally, where a failure should be visible immediately.
  retries: process.env.CI ? 2 : 0,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5199',
    viewport: { width: 1100, height: 700 },
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    // Force IPv4: vite's default 'localhost' may bind to ::1 only, which
    // breaks the 127.0.0.1 readiness check on some hosts.
    command: 'npm run dev -- --port 5199 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:5199',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})