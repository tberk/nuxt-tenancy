import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'

const html = { accept: 'text/html' }
const rootDir = fileURLToPath(new URL('./fixtures/scope', import.meta.url))

describe('the tenancy route rule with unknownHost: continue', async () => {
  await setup({
    rootDir,
    browser: true,
    nuxtConfig: {
      tenancy: { unknownHost: 'continue' },
    },
  })

  it('hydrates a continued unknown and checks both SPA scopes without assuming apex', async () => {
    const page = await createPage()
    const requests: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/__tenancy')
        requests.push(request.url())
    })
    try {
      for (const path of ['/', '/spa', '/static-open']) {
        await page.goto(urlWithHost(path, 'unknown.localhost'), { waitUntil: 'hydration' })
        if (path === '/spa') {
          expect(await page.textContent('#error')).toBe('404')
          expect(requests).toHaveLength(1)
        }
        else {
          await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'unknown')
          expect(requests).toHaveLength(path === '/' ? 0 : 2)
          if (path === '/static-open') {
            await page.click('#to-pricing')
            expect(await page.textContent('#error')).toBe('404')
            expect(requests).toHaveLength(2)
          }
        }
      }
    }
    finally {
      await page.close()
    }
  })

  it('serves an unknown host only routes with no scope', async () => {
    expect(JSON.parse((await fetchWithHost('/api/both', 'evil.test')).body)).toEqual({ route: 'both', tenant: null, state: 'unknown' })
    expect((await fetchWithHost('/api/tenant/open', 'evil.test')).status).toBe(200)
    expect((await fetchWithHost('/', 'evil.test', { headers: html })).status).toBe(200)
  })

  it('answers scoped routes with a 404 for an unknown host', async () => {
    for (const path of ['/api/tenant', '/api/apex']) {
      const res = await fetchWithHost(path, 'evil.test', { headers: { accept: 'application/json' } })
      expect(res.status).toBe(404)
      expect(res.body).toBe('Not Found')
      expect(res.headers['cache-control']).toBe('no-store')
    }
    expect((await fetchWithHost('/dashboard', 'evil.test', { headers: html })).status).toBe(404)
    expect((await fetchWithHost('/pricing', 'evil.test', { headers: html })).status).toBe(404)
  })

  it('renders only pages with no scope in their page meta for an unknown host', async () => {
    expect((await fetchWithHost('/meta-any', 'evil.test', { headers: html })).status).toBe(200)
    expect((await fetchWithHost('/account/login', 'evil.test', { headers: html })).status).toBe(200)
    for (const path of ['/meta-tenant', '/meta-apex', '/account']) {
      const res = await fetchWithHost(path, 'evil.test', { headers: html })
      expect(res.status).toBe(404)
      expect(res.body).toContain(`Page not found: ${path}`)
    }
  })

  it('denies malformed authorities even on unscoped routes', async () => {
    expect((await fetchWithHost('/api/both', 'acme..localhost')).status).toBe(404)
    expect((await fetchWithHost('/api/tenant', 'acme..localhost')).status).toBe(404)
  })

  it('still scopes tenants and the apex', async () => {
    expect((await fetchWithHost('/api/tenant', 'acme.localhost')).status).toBe(200)
    expect((await fetchWithHost('/api/tenant', 'localhost')).status).toBe(404)
    expect((await fetchWithHost('/api/apex', 'localhost')).status).toBe(200)
  })
})
