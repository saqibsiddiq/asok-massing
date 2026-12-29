import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['bench/**/*.bench.test.ts'], disableConsoleIntercept: true, fileParallelism: false, testTimeout: 60_000 },
})
