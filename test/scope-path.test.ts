import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from './utils'
import type { HostResponse } from './utils'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

const html = { accept: 'text/html' }
const rootDir = fileURLToPath(new URL('./fixtures/scope', import.meta.url))

describe('the tenancy route rule with tenants in the path', async () => {
  await setup({
    rootDir,
    nuxtConfig: {
      tenancy: { resolvers: ['path'] },
    },
  })

  it('matches the rule by the path without the tenant\'s prefix', async () => {
    const res = await fetchWithHost('/acme/api/tenant', 'localhost')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ route: 'tenant', tenant: 'acme', state: 'tenant' })
    expect((await fetchWithHost('/globex/api/tenant/deeper', 'localhost')).status).toBe(404)
  })

  it('serves a tenant route to tenants only', async () => {
    expect((await fetchWithHost('/api/tenant', 'localhost')).status).toBe(404)
    expect((await fetchWithHost('/api/tenant', 'www.localhost')).status).toBe(404)
  })

  it('serves an apex route to the apex only', async () => {
    expect(JSON.parse((await fetchWithHost('/api/apex', 'localhost')).body)).toEqual({ route: 'apex', tenant: null, state: 'apex' })
    expect((await fetchWithHost('/acme/api/apex', 'localhost')).status).toBe(404)
  })

  it('serves a route with no rule, and one opened with "any", to both', async () => {
    for (const path of ['/api/both', '/api/tenant/open']) {
      expect(JSON.parse((await fetchWithHost(path, 'localhost')).body)).toMatchObject({ state: 'apex' })
      expect(JSON.parse((await fetchWithHost(`/acme${path}`, 'localhost')).body)).toMatchObject({ tenant: 'acme' })
    }
  })

  it('scopes pages', async () => {
    const dashboard = await fetchWithHost('/acme/dashboard', 'localhost', html)
    expect(dashboard.status).toBe(200)
    expect(text(dashboard, 'tenant')).toBe('acme')
    expect((await fetchWithHost('/dashboard', 'localhost', html)).status).toBe(404)

    expect((await fetchWithHost('/pricing', 'localhost', html)).status).toBe(200)
    const pricing = await fetchWithHost('/acme/pricing', 'localhost', html)
    expect(pricing.status).toBe(404)
    expect(text(pricing, 'error')).toBe('404')
    expect(text(pricing, 'tenant')).toBe('acme')
  })

  it('gives the payload of a page the scope of the page', async () => {
    expect((await fetchWithHost('/acme/reports', 'localhost', html)).status).toBe(200)
    expect((await fetchWithHost('/acme/reports/_payload.json', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/reports/_payload.json', 'localhost')).status).toBe(404)
  })

  it('answers the tenancy endpoint below a prefix', async () => {
    expect((await fetchWithHost('/acme/__tenancy', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/__tenancy', 'localhost')).status).toBe(200)
  })

  it('checks routes called with tenantFetch', async () => {
    expect(JSON.parse((await fetchWithHost('/acme/api/fetch?path=/api/tenant', 'localhost')).body)).toEqual({ status: 200, body: { route: 'tenant', tenant: 'acme', state: 'tenant' } })
    expect(JSON.parse((await fetchWithHost('/acme/api/fetch?path=/api/apex', 'localhost')).body)).toEqual({ status: 404, body: null })
    expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/tenant', 'localhost')).body)).toEqual({ status: 404, body: null })
    expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/apex', 'localhost')).body)).toMatchObject({ status: 200 })
  })
})
