import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

function varies(headers: Record<string, string | string[] | undefined>): string[] {
  return String(headers.vary ?? '').split(',').map(name => name.trim().toLowerCase())
}

// The app behind a proxy that sets X-Forwarded-Host. Host
// is the proxy's upstream address, the same for every tenant.
const UPSTREAM = 'app.internal:3000'

describe('behind a proxy', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    nuxtConfig: {
      tenancy: {
        trustForwardedHost: true,
      },
    },
  })

  describe('trustForwardedHost', () => {
    it('resolves the tenant from X-Forwarded-Host', async () => {
      const res = await fetchWithHost('/api/tenant', UPSTREAM, { headers: { 'x-forwarded-host': 'globex.localhost' } })
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toMatchObject({
        tenant: { id: 'globex' },
        tenancy: { state: 'tenant', host: 'globex.localhost', source: 'static' },
      })
    })

    it('uses the forwarded port and ignores an untrusted forwarded scheme in links', async () => {
      for (const host of ['acme.localhost:8001', 'globex.localhost:8002']) {
        const headers = { 'x-forwarded-host': `evil.test, ${host}`, 'x-forwarded-proto': 'https' }
        const res = await fetchWithHost('/api/urls', UPSTREAM, { headers })
        expect(JSON.parse(res.body)[1]).toBe(`http://globex.localhost:${host.split(':')[1]}`)
      }
    })

    it('uses the last host of a list', async () => {
      const res = await fetchWithHost('/api/tenant', UPSTREAM, { headers: { 'x-forwarded-host': 'evil.com, acme.localhost' } })
      expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'acme' } })
    })

    it.each(['globex.localhost,', 'globex.localhost, bad host', '127.1'])('rejects invalid final authorities %j', async (value) => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost', { headers: { 'x-forwarded-host': value } })
      expect(res.status).toBe(404)
    })

    it('falls back to Host without X-Forwarded-Host', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost')
      expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'acme' } })
    })

    it('responds 404 to an unknown forwarded host', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost', { headers: { 'x-forwarded-host': 'evil.com' } })
      expect(res.status).toBe(404)
    })
  })

  it('ignores a forged tenant ID on both tenants and the apex', async () => {
    for (const [host, id] of [['acme.localhost', 'acme'], ['globex.localhost', 'globex'], ['localhost', null]] as const) {
      const headers = { 'x-tenant-id': id === 'acme' ? 'globex' : 'acme', 'x-forwarded-host': host }
      const res = await fetchWithHost('/api/tenant', UPSTREAM, { headers })
      expect(JSON.parse(res.body).tenancy.tenantId).toBe(id)
    }
  })

  describe('cached routes', () => {
    it('keep forwarded hosts apart', async () => {
      const acme = await fetchWithHost('/api/cached', UPSTREAM, { headers: { 'x-forwarded-host': 'acme.localhost' } })
      const globex = await fetchWithHost('/api/cached', UPSTREAM, { headers: { 'x-forwarded-host': 'globex.localhost' } })
      const acmeAgain = await fetchWithHost('/api/cached', UPSTREAM, { headers: { 'x-forwarded-host': 'acme.localhost' } })
      expect(JSON.parse(acme.body).tenant).toBe('acme')
      expect(JSON.parse(globex.body).tenant).toBe('globex')
      expect(JSON.parse(acmeAgain.body)).toEqual(JSON.parse(acme.body))
    })

    it('keep pages apart', async () => {
      const acme = await fetchWithHost('/cached', UPSTREAM, { headers: { 'x-forwarded-host': 'acme.localhost' } })
      const globex = await fetchWithHost('/cached', UPSTREAM, { headers: { 'x-forwarded-host': 'globex.localhost' } })
      expect(acme.body).toMatch(/<p id="tenant">\s*acme\s*<\/p>/)
      expect(globex.body).toMatch(/<p id="tenant">\s*globex\s*<\/p>/)
    })

    it('send Vary with every header the tenant comes from', async () => {
      const res = await fetchWithHost('/api/cached', UPSTREAM, { headers: { 'x-forwarded-host': 'acme.localhost' } })
      expect(varies(res.headers)).toEqual(expect.arrayContaining(['host', 'x-forwarded-host']))
      expect(varies(res.headers)).not.toContain('x-tenant-id')
    })
  })

  describe('tenantFetch', () => {
    it('passes on X-Forwarded-Host', async () => {
      const res = await fetchWithHost('/api/internal/tenant-fetch', UPSTREAM, { headers: { 'x-forwarded-host': 'globex.localhost' } })
      expect(JSON.parse(res.body)).toMatchObject({ status: 200, body: { tenant: 'globex', host: UPSTREAM } })
    })
  })
})
