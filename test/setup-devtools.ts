import { setup, startServer, useTestContext } from '@nuxt/test-utils/e2e'
import { beforeAll } from 'vitest'

export async function setupDevtools(rootDir: string, browser = false) {
  await setup({
    rootDir,
    dev: true,
    browser,
    build: true,
    server: false,
    // DevTools turns itself off under a test runner, which sets these.
    env: { TEST: '', VITEST: '', NODE_ENV: 'development' },
  })

  beforeAll(async () => {
    // Test Utils builds in Vitest and starts the CLI in the same directory.
    // Stop the first watcher before the CLI clears the Nitro worker entry.
    await useTestContext().nuxt!.close()
    await startServer()
  }, useTestContext().options.setupTimeout)
}
