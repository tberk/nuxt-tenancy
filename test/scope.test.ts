import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

const html = { accept: 'text/html' }

describe('the tenancy route rule', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/scope', import.meta.url)),
  })

  describe('server routes', () => {
    it('serves a tenant route to tenants only', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost')
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ route: 'tenant', tenant: 'acme', state: 'tenant' })
      expect((await fetchWithHost('/api/tenant', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/tenant', 'www.localhost')).status).toBe(404)
    })

    it('serves an apex route to the apex only', async () => {
      expect(JSON.parse((await fetchWithHost('/api/apex', 'localhost')).body)).toEqual({ route: 'apex', tenant: null, state: 'apex' })
      expect((await fetchWithHost('/api/apex', 'www.localhost')).status).toBe(200)
      expect((await fetchWithHost('/api/apex', 'acme.localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/apex', 'globex.localhost')).status).toBe(404)
    })

    it('serves a route with no rule to both', async () => {
      expect(JSON.parse((await fetchWithHost('/api/both', 'acme.localhost')).body)).toMatchObject({ tenant: 'acme' })
      expect(JSON.parse((await fetchWithHost('/api/both', 'localhost')).body)).toMatchObject({ state: 'apex' })
    })

    it('opens a route below a scoped pattern with "any"', async () => {
      expect(JSON.parse((await fetchWithHost('/api/tenant/open', 'localhost')).body)).toMatchObject({ route: 'open', state: 'apex' })
      expect(JSON.parse((await fetchWithHost('/api/tenant/open', 'acme.localhost')).body)).toMatchObject({ route: 'open', tenant: 'acme' })
    })

    it.each(['POST', 'HEAD'])('denies %s before middleware', async (method) => {
      const res = await fetchWithHost('/api/tenant', 'localhost', { method })
      expect(res.status).toBe(404)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.headers['x-stamp']).toBeUndefined()
      expect(res.body).toBe(method === 'HEAD' ? '' : 'Not Found')
    })

    it('ignores the query string and matches the path as route rules do', async () => {
      expect((await fetchWithHost('/api/tenant?host=acme', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/tenant/', 'localhost')).status).toBe(404)
    })

    it('answers JSON requests with a plain 404', async () => {
      const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { accept: 'application/json' } })
      expect(res.status).toBe(404)
      expect(res.body).toBe('Not Found')
      expect(res.headers['cache-control']).toBe('no-store')
    })
  })

  describe('hosts on neither side', () => {
    it('serves a reserved subdomain only routes with no scope', async () => {
      expect((await fetchWithHost('/api/both', 'admin.localhost')).status).toBe(200)
      expect((await fetchWithHost('/api/tenant/open', 'admin.localhost')).status).toBe(200)
      expect((await fetchWithHost('/api/tenant', 'admin.localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/apex', 'admin.localhost')).status).toBe(404)
      expect((await fetchWithHost('/pricing', 'admin.localhost', { headers: html })).status).toBe(404)
    })

    it('denies unknown hosts regardless of scope', async () => {
      for (const path of ['/api/tenant', '/api/apex', '/api/both']) {
        const res = await fetchWithHost(path, 'evil.test', { headers: { accept: 'application/json' } })
        expect(res.status).toBe(404)
        expect(res.body).toBe('Not Found')
      }
    })
  })

  describe('pages', () => {
    it('renders a tenant page for tenants only', async () => {
      for (const path of ['/dashboard', '/dashboard/settings']) {
        const res = await fetchWithHost(path, 'acme.localhost', { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'tenant')).toBe('acme')
        expect((await fetchWithHost(path, 'localhost', { headers: html })).status).toBe(404)
      }
    })

    it('renders an apex page for the apex only', async () => {
      const res = await fetchWithHost('/pricing', 'localhost', { headers: html })
      expect(res.status).toBe(200)
      expect(text(res, 'page')).toBe('pricing')
      expect((await fetchWithHost('/pricing', 'acme.localhost', { headers: html })).status).toBe(404)
    })

    it('denies a page outside the rule without rendering the app', async () => {
      for (const [path, host] of [['/pricing', 'acme.localhost'], ['/dashboard', 'localhost']] as const) {
        const res = await fetchWithHost(path, host, { headers: html })
        expect(res.status).toBe(404)
        expect(res.headers['cache-control']).toBe('no-store')
        expect(res.body).toBe('Not Found')
      }
    })

    it('renders a page with no rule for both', async () => {
      expect(text(await fetchWithHost('/', 'acme.localhost', { headers: html }), 'state')).toBe('tenant')
      expect(text(await fetchWithHost('/', 'localhost', { headers: html }), 'state')).toBe('apex')
    })

    it('gives the payload of a page the scope of the page', async () => {
      expect((await fetchWithHost('/reports', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/reports', 'localhost', { headers: html })).status).toBe(404)
      const payload = await fetchWithHost('/reports/_payload.json', 'acme.localhost')
      expect(payload.status).toBe(200)
      expect((await fetchWithHost('/reports/_payload.json', 'localhost')).status).toBe(404)
    })
  })

  describe('paths that are never scoped', () => {
    it('answers the tenancy endpoint on every host', async () => {
      expect((await fetchWithHost('/__tenancy', 'localhost')).status).toBe(200)
      expect((await fetchWithHost('/__tenancy', 'acme.localhost')).status).toBe(200)
    })

    it('serves unscoped ignored paths', async () => {
      expect((await fetchWithHost('/healthz', 'localhost')).status).toBe(200)
      expect((await fetchWithHost('/healthz', 'evil.test')).status).toBe(200)
    })
  })

  describe('tenantFetch', () => {
    it('reaches a tenant route as the tenant', async () => {
      const res = await fetchWithHost('/api/fetch?path=/api/tenant', 'acme.localhost')
      expect(JSON.parse(res.body)).toEqual({ status: 200, body: { route: 'tenant', tenant: 'acme', state: 'tenant' } })
    })

    it('does not reach a route outside the scope of the caller', async () => {
      expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/apex', 'acme.localhost')).body)).toEqual({ status: 404, body: null })
      expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/tenant', 'localhost')).body)).toEqual({ status: 404, body: null })
    })
  })
})
