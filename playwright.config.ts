import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './browser',
  workers: 1,
  timeout: 30000,
  use: { baseURL: process.env.AI_BRAIN_URL || 'http://localhost:4173/', trace: 'retain-on-failure', channel: process.env.AI_BRAIN_BROWSER },
  webServer: process.env.AI_BRAIN_URL ? undefined : {
    command: 'npm run preview -- --host localhost --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
  },
})
