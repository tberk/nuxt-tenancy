import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('tenantFetchAs below an app base', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/fixed-base', import.meta.url)),
  })

  it('rejects malformed hosts and non-local targets', async () => {
    const res = await fetchWithHost('/app/api/as?invalid=1', 'localhost')
    expect(JSON.parse(res.body)).toEqual([true, true, true])
  })

  it.each(['localhost', 'acme.localhost', 'globex.localhost'])('starts independent requests from %s', async (host) => {
    const res = await fetchWithHost('/app/api/as', host, { headers: { cookie: 'visitor=acme', authorization: 'Bearer visitor' } })
    expect(res.status).toBe(200)
    const clean = { task: null, proto: 'https', cookie: null, authorization: null, base: '/app/' }
    expect(JSON.parse(res.body)).toEqual([
      { ...clean, host: 'globex.localhost:3010', id: 'globex' },
      { ...clean, host: 'acme.localhost', id: 'acme' },
      404,
      { ...clean, host: 'localhost', id: null },
      404,
    ])
  })
})
