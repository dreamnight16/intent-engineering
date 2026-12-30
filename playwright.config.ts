import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './test/ui',
  workers: 1,
  timeout: 35_000,
  use: {
    baseURL: 'http://127.0.0.1:4789',
    launchOptions: { executablePath: process.env.IE_CHROMIUM },
    reducedMotion: 'reduce',
  },
  webServer: {
    command: 'node examples/studio/server.ts',
    env: { PORT: '4789', IE_BASE_URL: 'http://127.0.0.1:1/v1' },
    url: 'http://127.0.0.1:4789/api/examples',
    reuseExistingServer: false,
  },
})
