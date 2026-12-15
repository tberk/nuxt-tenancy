import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

function varies(res: HostResponse): string[] {
  return String(res.headers.vary ?? '').split(',').map(name => name.trim().toLowerCase())
}

describe('cache safety', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  })

  describe('a page cached with swr', () => {
    it('serves each tenant its own page', async () => {
      const acme = await fetchWithHost('/cached', 'acme.localhost')
      const globex = await fetchWithHost('/cached', 'globex.localhost')
      expect(text(acme, 'tenant')).toBe('acme')
      expect(text(globex, 'tenant')).toBe('globex')
      expect(text(globex, 'render')).not.toBe(text(acme, 'render'))
    })

    it('still caches per tenant', async () => {
      const first = await fetchWithHost('/cached', 'acme.localhost')
      const second = await fetchWithHost('/cached', 'acme.localhost')
      // Without a cache hit the test above would pass for the wrong reason.
      expect(text(second, 'render')).toBe(text(first, 'render'))
    })

    it('keeps the apex apart from tenants', async () => {
      await fetchWithHost('/cached', 'acme.localhost')
      const apex = await fetchWithHost('/cached', 'localhost')
      expect(text(apex, 'tenant')).toBe('none')
    })

    it('sends Vary: host', async () => {
      const res = await fetchWithHost('/cached', 'acme.localhost')
      expect(varies(res)).toContain('host')
    })

    it('serves each tenant its own payload', async () => {
      const acme = await fetchWithHost('/cached/_payload.json', 'acme.localhost')
      const globex = await fetchWithHost('/cached/_payload.json', 'globex.localhost')
      expect(acme.status).toBe(200)
      expect(globex.status).toBe(200)
      expect(acme.body).toContain('tenant:acme')
      expect(acme.body).not.toContain('tenant:globex')
      expect(globex.body).toContain('tenant:globex')
      expect(globex.body).not.toContain('tenant:acme')
      expect(varies(globex)).toContain('host')
    })
  })

  describe('an API route cached with cache', () => {
    it('serves each tenant its own response', async () => {
      const acme = JSON.parse((await fetchWithHost('/api/cached', 'acme.localhost')).body)
      const globex = JSON.parse((await fetchWithHost('/api/cached', 'globex.localhost')).body)
      const acmeAgain = JSON.parse((await fetchWithHost('/api/cached', 'acme.localhost')).body)
      expect(acme.tenant).toBe('acme')
      expect(globex.tenant).toBe('globex')
      expect(acmeAgain).toEqual(acme)
    })

    it('sends Vary: host', async () => {
      const res = await fetchWithHost('/api/cached', 'globex.localhost')
      expect(varies(res)).toContain('host')
    })
  })

  describe('error responses', () => {
    it('never serves a tenant page to a host without a tenant', async () => {
      const tenant = await fetchWithHost('/cached-tenant-only', 'acme.localhost', { headers: { accept: 'text/html' } })
      expect(tenant.status).toBe(200)
      expect(text(tenant, 'tenant')).toBe('acme')

      const apex = await fetchWithHost('/cached-tenant-only', 'localhost', { headers: { accept: 'text/html' } })
      expect(apex.status).toBe(404)
    })

    it('does not cache a 404 for a host without a tenant', async () => {
      const apex = await fetchWithHost('/cached-tenant-only', 'localhost', { headers: { accept: 'text/html' } })
      expect(apex.status).toBe(404)
      const tenant = await fetchWithHost('/cached-tenant-only', 'globex.localhost', { headers: { accept: 'text/html' } })
      expect(tenant.status).toBe(200)
      expect(text(tenant, 'tenant')).toBe('globex')
    })

    it('does not cache the 404 for an unknown host', async () => {
      const unknown = await fetchWithHost('/cached', 'evil.com', { headers: { accept: 'text/html' } })
      expect(unknown.status).toBe(404)
      const again = await fetchWithHost('/cached', 'evil.com', { headers: { accept: 'text/html' } })
      expect(again.status).toBe(404)
      expect(again.headers['cache-control'] ?? '').not.toMatch(/max-?age/)
    })
  })
})
