import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('unknownHost: continue', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    nuxtConfig: {
      tenancy: { unknownHost: 'continue', rootDomains: ['localhost', 'app.localhost'] },
    },
  })

  it('lets an unknown host through with no tenant', async () => {
    const res = await fetchWithHost('/api/tenant', 'evil.com')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({
      tenant: null,
      tenancy: { state: 'unknown', tenantId: null, host: 'evil.com', reason: 'no-match' },
    })
  })

  it.each([
    ['missing', 'localhost'],
    ['other', 'app.localhost'],
  ])('keeps the host match for %s.%s on the server and in the app', async (subdomain, rootDomain) => {
    const host = `${subdomain}.${rootDomain}`
    const api = await fetchWithHost('/api/tenant', host)
    expect(JSON.parse(api.body)).toEqual({
      tenant: null,
      tenancy: { state: 'unknown', tenantId: null, host, reason: 'no-match', rootDomain, subdomain },
    })
    const page = await fetchWithHost('/', host)
    expect(page.status).toBe(200)
    expect(page.body).toContain(`<p id="place">${rootDomain}|${subdomain}</p>`)
    expect((await fetchWithHost('/api/tenant-only', host)).status).toBe(404)
  })

  it('reports a malformed host as unknown with no host', async () => {
    const res = await fetchWithHost('/api/tenant', 'acme..localhost')
    expect(JSON.parse(res.body)).toMatchObject({ tenancy: { state: 'unknown', host: null, reason: 'malformed-host' } })
  })

  it('renders pages for an unknown host', async () => {
    const res = await fetchWithHost('/', 'evil.com')
    expect(res.status).toBe(200)
    expect(res.body).toContain('<div>basic</div>')
  })

  it('still responds 404 from requireTenant', async () => {
    const res = await fetchWithHost('/api/tenant-only', 'evil.com')
    expect(res.status).toBe(404)
  })

  it('still resolves tenants', async () => {
    const res = await fetchWithHost('/api/tenant', 'acme.localhost')
    expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'acme' } })
  })
})
