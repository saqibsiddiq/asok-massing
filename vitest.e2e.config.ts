import { defineConfig } from 'vitest/config'

// Drives the real page in the installed Chrome: npm run test:e2e
export default defineConfig({
  test: { include: ['e2e/**/*.test.ts'], globalSetup: ['e2e/server.ts'], testTimeout: 60_000, hookTimeout: 60_000, maxWorkers: 1 },
})
