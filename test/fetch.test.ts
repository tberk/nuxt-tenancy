import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

async function getJson(path: string, host: string) {
  const res = await fetchWithHost(path, host)
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}

describe('internal calls', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  })

  describe('tenantFetch', () => {
    it('calls a route as the same tenant', async () => {
      expect(await getJson('/api/internal/tenant-fetch', 'acme.localhost')).toEqual({
        status: 200,
        body: { tenant: 'acme', state: 'tenant', host: 'acme.localhost' },
      })
      expect(await getJson('/api/internal/tenant-fetch', 'globex.localhost')).toMatchObject({
        body: { tenant: 'globex' },
      })
    })

    it('does not forward the proxy scheme by default', async () => {
      const res = await fetchWithHost('/api/internal/tenant-fetch', 'acme.localhost', { headers: { 'x-forwarded-proto': 'https' } })
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body).body).not.toHaveProperty('proto')
    })

    it('keeps the apex on the apex', async () => {
      expect(await getJson('/api/internal/tenant-fetch', 'localhost')).toMatchObject({
        body: { tenant: null, state: 'apex' },
      })
    })

    it('keeps the port of the host', async () => {
      expect(await getJson('/api/internal/tenant-fetch', 'acme.localhost:3000')).toMatchObject({
        body: { tenant: 'acme', host: 'acme.localhost:3000' },
      })
    })

    it('ignores a host passed in its options', async () => {
      expect(await getJson('/api/internal/tenant-fetch?host=globex.localhost', 'acme.localhost')).toMatchObject({
        body: { tenant: 'acme' },
      })
    })

    it('forwards the visitor\'s credentials by default', async () => {
      const credentials = { cookie: 'session=acme-visitor', authorization: 'Bearer acme-token' }
      const res = await fetchWithHost('/api/internal/credentials', 'acme.localhost', { headers: credentials })
      expect(JSON.parse(res.body)).toEqual({ tenant: 'acme', ...credentials })
    })

    it('calls a route as a stranger with forwardHeaders: false', async () => {
      const credentials = { cookie: 'session=acme-visitor', authorization: 'Bearer acme-token' }
      for (const tenant of ['acme', 'globex']) {
        const res = await fetchWithHost('/api/internal/credentials?forward=false', `${tenant}.localhost`, { headers: credentials })
        // Still the caller's tenant, without the visitor's cookie or token.
        expect(JSON.parse(res.body)).toEqual({ tenant, cookie: null, authorization: null })
      }
    })

    it('refuses an absolute URL', async () => {
      const { error } = await getJson('/api/internal/external', 'acme.localhost')
      expect(error).toMatch(/only calls routes of this app/)
    })

    it('is needed: serverFetch alone loses the tenant', async () => {
      // Nitro v2 calls the route as `localhost`, Nitro v3 with no host at all.
      const { status, body } = await getJson('/api/internal/server-fetch', 'acme.localhost')
      expect(body?.tenant ?? null).not.toBe('acme')
      expect([200, 404]).toContain(status)
    })
  })

  describe('during server rendering', () => {
    it('gives API routes the tenant of the page', async () => {
      for (const tenant of ['acme', 'globex']) {
        const res = await fetchWithHost('/internal', `${tenant}.localhost`)
        expect(res.status).toBe(200)
        expect(res.body).toMatch(new RegExp(`<p id="direct">\\s*${tenant}\\s*</p>`))
        expect(res.body).toMatch(new RegExp(`<p id="request">\\s*${tenant}\\s*</p>`))
        expect(res.body).toMatch(new RegExp(`<p id="nested">\\s*${tenant}\\s*</p>`))
      }
    })

    it('gives API routes no tenant on the apex', async () => {
      const res = await fetchWithHost('/internal', 'localhost')
      expect(res.body).toMatch(/<p id="direct">\s*none\s*<\/p>/)
      expect(res.body).toMatch(/<p id="request">\s*none\s*<\/p>/)
      expect(res.body).toMatch(/<p id="nested">\s*none\s*<\/p>/)
    })
  })
})
