import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // e2e suites build a Nuxt app, which can take a while on a cold CI runner.
    hookTimeout: 180_000,
    testTimeout: 30_000,
  },
})
