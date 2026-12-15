import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('development override turned off', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/override', import.meta.url)),
    dev: true,
    nuxtConfig: { tenancy: { devOverride: false } },
  })

  it('has no endpoint', async () => {
    const res = await fetchWithHost('/__tenancy/override?host=acme.test', 'localhost')
    expect(res.status).toBe(404)
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('ignores the cookie', async () => {
    const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { cookie: 'nuxt-tenancy-override=host%3Dacme.test' } })
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body).tenancy).toEqual({ state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' })
  })
})
