import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'

describe('server context', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  })

  it('builds the expected Nuxt and Nitro versions for Node', async () => {
    await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
  })

  it.each([
    ['acme.localhost', 'acme'],
    ['globex.localhost:3000', 'globex'],
    ['ACME.localhost.', 'acme'],
  ])('resolves %j to tenant %j', async (host, id) => {
    const res = await fetchWithHost('/api/tenant', host)
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({
      tenant: { id },
      tenancy: { state: 'tenant', tenantId: id, resolver: 'subdomain' },
    })
  })

  it('resolves the tenant before the app\'s own server middleware runs', async () => {
    const res = await fetchWithHost('/api/middleware-tenant', 'acme.localhost')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ tenantId: 'acme' })
  })

  it('has no tenant on the apex', async () => {
    const res = await fetchWithHost('/api/tenant', 'localhost:3000')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({
      tenant: null,
      tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' },
    })
  })

  it.each([
    ['an unrelated host', 'evil.com'],
    ['a subdomain that is not a known tenant', 'initech.localhost'],
    ['a nested subdomain', 'eu.acme.localhost'],
    ['a malformed host', 'acme..localhost'],
    ['a port out of range', 'acme.localhost:99999'],
    ['a list of hosts', 'acme.localhost, evil.com'],
    ['an IP address', '127.0.0.1'],
  ])('responds 404 to %s', async (_, host) => {
    const res = await fetchWithHost('/api/tenant', host)
    expect(res.status).toBe(404)
  })

  it('renders the Nuxt 404 error page for an unknown host', async () => {
    const res = await fetchWithHost('/', 'evil.com', { headers: { accept: 'text/html' } })
    expect(res.status).toBe(404)
    expect(res.headers['content-type']).toContain('text/html')
    expect(res.body).toMatch(/<title>404\b/)
    expect(res.body).not.toContain('<div>basic</div>')
  })

  it('renders pages for tenants and the apex', async () => {
    for (const host of ['acme.localhost', 'localhost']) {
      const res = await fetchWithHost('/', host)
      expect(res.status).toBe(200)
      expect(res.body).toContain('<div>basic</div>')
    }
  })

  it('skips resolution on ignored paths, whatever the host', async () => {
    for (const host of ['evil.com', '10.0.0.5:3000', 'acme.localhost']) {
      const res = await fetchWithHost('/healthz', host)
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ ok: true, tenancy: null })
    }
  })

  describe('spoofed headers', () => {
    it('ignores X-Forwarded-Host unless trustForwardedHost is on', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost', { headers: { 'x-forwarded-host': 'globex.localhost' } })
      expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'acme' } })

      const unknown = await fetchWithHost('/api/tenant', 'evil.com', { headers: { 'x-forwarded-host': 'globex.localhost' } })
      expect(unknown.status).toBe(404)
    })

    it('ignores the tenant header unless the header resolver is on', async () => {
      const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { 'x-tenant-id': 'acme' } })
      expect(JSON.parse(res.body)).toMatchObject({ tenant: null, tenancy: { state: 'apex' } })
    })
  })

  describe('getTenants', () => {
    const listed = [
      { id: 'acme', primary: { subdomain: 'acme' }, public: { name: 'Acme Corp', color: '#e11d48' }, private: { secret: 'acme-server-only-secret' } },
      { id: 'globex', primary: { subdomain: 'globex' }, public: {}, private: {} },
    ]

    it('lists the tenants of the option, in order, to every host alike', async () => {
      for (const host of ['localhost', 'acme.localhost', 'globex.localhost']) {
        const res = await fetchWithHost('/api/tenants', host)
        expect(JSON.parse(res.body).tenants).toEqual(listed)
      }
    })

    it('uses configured records for job IDs and fills omitted data on loaded records', async () => {
      const { jobs, loaded } = JSON.parse((await fetchWithHost('/api/tenants', 'globex.localhost')).body)
      expect(jobs).toEqual(listed.map(tenant => tenant.private))
      expect(loaded).toEqual({ id: 'other', public: {}, private: { secret: 'loaded' } })
    })

    it('leaves server-only fields out of the public part', async () => {
      const body = (await fetchWithHost('/api/tenants', 'globex.localhost')).body
      expect(JSON.parse(body).public).toEqual(listed.map(tenant => ({ id: tenant.id, public: tenant.public })))
      expect(JSON.stringify(JSON.parse(body).public)).not.toContain('secret')
    })

    it('cannot be changed by a request', async () => {
      expect(JSON.parse((await fetchWithHost('/api/tenants', 'acme.localhost')).body).frozen).toBe(true)
      // The tenant that requests resolve to is the same as before.
      expect(JSON.parse((await fetchWithHost('/api/tenant', 'acme.localhost')).body).tenant.id).toBe('acme')
      expect(JSON.parse((await fetchWithHost('/api/tenants', 'globex.localhost')).body).tenants).toEqual(listed)
    })
  })

  describe('getTenantLookupCacheStats', () => {
    it('is null without a lookup resolver', async () => {
      const res = await fetchWithHost('/api/cache-stats', 'acme.localhost')
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ stats: null })
    })
  })

  describe('requireTenant', () => {
    it('returns the tenant', async () => {
      const res = await fetchWithHost('/api/tenant-only', 'globex.localhost')
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ id: 'globex' })
    })

    it('responds 404 on the apex', async () => {
      const res = await fetchWithHost('/api/tenant-only', 'localhost')
      expect(res.status).toBe(404)
    })
  })
})
