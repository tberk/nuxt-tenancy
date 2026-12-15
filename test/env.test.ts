import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

// Built without trustForwardedHost, so cached routes vary by Host alone, then
// run with it turned on by an environment variable.
describe('runtime options that cached routes do not vary by', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    env: { NUXT_TENANCY_TRUST_FORWARDED_HOST: 'true' },
  })

  it('fails every request instead of sharing cached pages between tenants', async () => {
    for (const path of ['/cached', '/api/tenant']) {
      const res = await fetchWithHost(path, 'app.internal:3000', { headers: { 'x-forwarded-host': 'acme.localhost' } })
      expect(res.status).toBe(500)
    }
  })
})
