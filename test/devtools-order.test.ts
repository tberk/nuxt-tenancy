import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

/**
 * `nuxt dev` with DevTools listed in `modules` before this module, so it is
 * set up first. Nuxt adds it after the app's modules when the app does not
 * list it, which is the order the other DevTools suites run in.
 */
describe('the DevTools tab with DevTools set up first', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/devtools', import.meta.url)),
    dev: true,
    // The fixture lists DevTools in front of this module with the last one.
    env: { TEST: '', VITEST: '', NODE_ENV: 'development', NUXT_TENANCY_TEST_DEVTOOLS_FIRST: '1' },
  })

  it('serves the tab', async () => {
    const res = await fetchWithHost('/__tenancy/devtools/', 'acme.localhost')
    expect(res.status).toBe(200)
    expect(res.body).toContain('<title>Tenancy</title>')
  })
})
