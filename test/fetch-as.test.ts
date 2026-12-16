import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('tenantFetchAs below an app base', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/path', import.meta.url)),
    nuxtConfig: { app: { baseURL: '/app/' } },
  })

  it('rejects malformed hosts and non-local targets', async () => {
    const res = await fetchWithHost('/app/api/as?invalid=1', 'localhost')
    expect(JSON.parse(res.body)).toEqual([true, true, true])
  })

  it.each(['', '/acme', '/globex'])('adds the prefix once below the app base for "%s"', async (prefix) => {
    const res = await fetchWithHost(`/app${prefix}/api/start`, 'localhost')
    expect(res.headers.location).toBe(`/app${prefix}/about?from=start`)
  })

  it.each(['/app/api/as', '/app/acme/api/as'])('starts independent requests from %s', async (path) => {
    const res = await fetchWithHost(path, 'localhost', { headers: { cookie: 'visitor=acme', authorization: 'Bearer visitor' } })
    expect(res.status).toBe(200)
    const clean = { task: null, proto: 'https', cookie: null, authorization: null, base: '/app/' }
    expect(JSON.parse(res.body)).toEqual([
      { ...clean, host: 'globex.localhost:3010', id: 'globex' },
      { ...clean, host: 'acme.localhost', id: 'acme' },
      { ...clean, host: 'localhost', id: 'globex', base: '/app/globex/' },
      { ...clean, host: 'localhost', id: null },
      404,
    ])
  })
})
