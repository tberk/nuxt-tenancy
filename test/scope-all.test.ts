import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'
import { nitroMajor } from './cache-rule'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

const html = { accept: 'text/html' }
const rootDir = fileURLToPath(new URL('./fixtures/scope', import.meta.url))

describe('a tenancy route rule on every path', async () => {
  await setup({
    rootDir,
    nuxtConfig: {
      // The module types the rule in the app, where its type template is.
      routeRules: {
        '/**': { tenancy: 'tenant' },
        '/__tenancy': { headers: { 'cache-control': 'public, max-age=60' } },
        '/meta-tenant': { tenancy: 'any' },
        '/api/both': { tenancy: 'any' },
        '/healthz/**': { tenancy: 'any' },
        '/ignored/**': { tenancy: 'any' },
        '/static-open': { tenancy: 'any' },
      } as Record<string, object>,
    },
  })

  it('serves tenants every route but those of the apex', async () => {
    expect(text(await fetchWithHost('/', 'acme.localhost', { headers: html }), 'state')).toBe('tenant')
    expect((await fetchWithHost('/dashboard', 'acme.localhost', { headers: html })).status).toBe(200)
    expect((await fetchWithHost('/api/tenant', 'acme.localhost')).status).toBe(200)
    // More specific rules still win over the pattern.
    expect((await fetchWithHost('/pricing', 'acme.localhost', { headers: html })).status).toBe(404)
    expect((await fetchWithHost('/api/apex', 'acme.localhost')).status).toBe(404)
  })

  it('leaves the apex the routes that say so', async () => {
    expect((await fetchWithHost('/', 'localhost', { headers: html })).status).toBe(404)
    expect((await fetchWithHost('/dashboard', 'localhost', { headers: html })).status).toBe(404)
    expect((await fetchWithHost('/pricing', 'localhost', { headers: html })).status).toBe(200)
    expect((await fetchWithHost('/api/apex', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/api/both', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/api/tenant/open', 'localhost')).status).toBe(200)
  })

  it('answers a path with no route with a 404 either way', async () => {
    expect((await fetchWithHost('/nope', 'localhost', { headers: html })).status).toBe(404)
    expect((await fetchWithHost('/nope', 'acme.localhost', { headers: html })).status).toBe(404)
  })

  it('exempts only Nuxt’s internal error render from the broad rule', async () => {
    const direct = await fetchWithHost('/__nuxt_error', 'localhost', { headers: html })
    expect(direct.status).toBe(404)
    expect(direct.body).toBe('Not Found')
    const res = await fetchWithHost('/meta-tenant', 'localhost', { headers: html })
    expect(text(res, 'error')).toBe('404')
    expect(text(res, 'tenant')).toBe('none')
  })

  it.each(['/__tenancy', '/__tenancy/'])('keeps %s uncached and subject to host policy under a broad scope', async (path) => {
    for (const id of ['acme', 'globex']) {
      const res = await fetchWithHost(path, `${id}.localhost`)
      expect(res.status).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(JSON.parse(res.body).tenant.id).toBe(id)
      // Only Nitro v3 dispatches HEAD to the registered GET handler.
      if (nitroMajor === 3) {
        const head = await fetchWithHost(path, `${id}.localhost`, { method: 'HEAD' })
        expect(head.status).toBe(200)
        expect(head.headers['cache-control']).toBe('no-store')
      }
    }

    const apex = await fetchWithHost(path, 'localhost')
    expect(apex.status).toBe(200)
    expect(apex.headers['cache-control']).toBe('no-store')
    expect(JSON.parse(apex.body).tenancy.state).toBe('apex')

    const head = await fetchWithHost(path, 'localhost', { method: 'HEAD' })
    expect(head.status).toBe(nitroMajor === 3 ? 200 : 404)
    expect(head.headers['cache-control']).toBe('no-store')

    const unknown = await fetchWithHost(path, 'missing.localhost')
    expect(unknown.status).toBe(404)
    expect(unknown.headers['cache-control']).toBe('no-store')

    const post = await fetchWithHost(path, 'localhost', { method: 'POST' })
    expect(post.status).toBe(404)
    expect(post.body).toBe('Not Found')
    expect(post.headers['x-stamp']).toBeUndefined()
  })

  it('leaves ignored paths outside the broad scope', async () => {
    expect((await fetchWithHost('/healthz', 'localhost')).status).toBe(200)
  })

  it('serves build assets to every host', async () => {
    const page = await fetchWithHost('/pricing', 'localhost', { headers: html })
    const asset = page.body.match(/(?:src|href)="(\/_nuxt\/[^"]+)"/)?.[1]
    expect(asset).toBeTruthy()
    expect((await fetchWithHost(asset!, 'localhost')).status).toBe(200)
  })
})
