import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

const COOKIE = 'nuxt-tenancy-override'

/** The cookie header of an override, as the endpoint sets it. */
function cookie(override: { host?: string, header?: string }): string {
  return `${COOKIE}=${encodeURIComponent(new URLSearchParams(override).toString())}`
}

function json(res: HostResponse) {
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}

/** The `Set-Cookie` header of a response, as one string. */
function setCookie(res: HostResponse): string {
  const header = res.headers['set-cookie']
  return Array.isArray(header) ? header.join('\n') : header ?? ''
}

describe('development override', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/override', import.meta.url)),
    dev: true,
    browser: true,
  })

  describe('the endpoint', () => {
    it('sets the override in a host-only session cookie and redirects', async () => {
      const res = await fetchWithHost('/__tenancy/override?host=Acme.Test&to=/about', 'localhost')
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('/about')
      expect(res.headers['cache-control']).toBe('no-store')
      const header = setCookie(res)
      expect(header).toMatch(new RegExp(`^${COOKIE}=host%3Dacme\\.test;`))
      expect(header).toMatch(/; Path=\//)
      expect(header).toMatch(/; HttpOnly/)
      expect(header).toMatch(/; SameSite=Lax/)
      expect(header).not.toMatch(/Domain=|Max-Age|Expires/i)
    })

    it('redirects to the base URL without a return path', async () => {
      const res = await fetchWithHost('/__tenancy/override?header=globex', 'localhost')
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('/')
      expect(setCookie(res)).toMatch(new RegExp(`^${COOKIE}=header%3Dglobex;`))
    })

    it('clears the override', async () => {
      const res = await fetchWithHost('/__tenancy/override?clear&to=/about', 'localhost', { headers: { cookie: cookie({ host: 'acme.test' }) } })
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('/about')
      expect(setCookie(res)).toMatch(new RegExp(`^${COOKIE}=; Max-Age=0; Path=/`))
    })

    it('answers the current override without a query', async () => {
      expect(json(await fetchWithHost('/__tenancy/override', 'localhost:3000'))).toEqual({ override: null, host: 'localhost' })
      const res = await fetchWithHost('/__tenancy/override', 'localhost', { headers: { cookie: cookie({ host: 'hooli.test', header: 'acme' }) } })
      expect(json(res)).toEqual({ override: { host: 'hooli.test', header: 'acme' }, host: 'localhost' })
    })

    it('answers on a host that has no tenant, so an override that leads nowhere can be cleared', async () => {
      const headers = { cookie: cookie({ host: 'nowhere.test' }) }
      expect((await fetchWithHost('/api/tenant', 'localhost', { headers })).status).toBe(404)
      const res = await fetchWithHost('/__tenancy/override?clear', 'localhost', { headers })
      expect(res.status).toBe(302)
      // A subdomain that is not a tenant. Hosts outside the root domains get a
      // 403 from the Vite dev server before the app sees them.
      expect((await fetchWithHost('/__tenancy/override', 'initech.localhost')).status).toBe(200)
    })

    it.each([
      ['a host that is not one', '?host=acme.test/admin'],
      ['a header value that is not a tenant id', '?header=acme%20corp'],
      ['no value', '?host='],
      ['a return path on another site', '?host=acme.test&to=//evil.com'],
      ['a return URL', '?host=acme.test&to=https://evil.com/'],
      ['a return path with a backslash', '?host=acme.test&to=/%5Cevil.com'],
      ['a return path with a tab', '?host=acme.test&to=/%09/evil.com'],
    ])('refuses %s with a 400 and sets nothing', async (_, query) => {
      const res = await fetchWithHost(`/__tenancy/override${query}`, 'localhost')
      expect(res.status).toBe(400)
      expect(res.headers['set-cookie']).toBeUndefined()
      expect(res.headers.location).toBeUndefined()
    })

    it('answers only GET', async () => {
      const res = await fetchWithHost('/__tenancy/override?host=acme.test', 'localhost', { method: 'POST' })
      expect(res.status).toBe(404)
      expect(res.headers['set-cookie']).toBeUndefined()
    })
  })

  describe('resolution', () => {
    it('resolves a custom domain on localhost with the customDomain resolver', async () => {
      const res = await fetchWithHost('/api/tenant', 'localhost:3000', { headers: { cookie: cookie({ host: 'acme.test' }) } })
      expect(json(res)).toEqual({
        tenant: 'acme',
        tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.test', resolver: 'customDomain', overridden: { host: 'localhost' } },
      })
    })

    it('resolves a host that only the lookup resolver knows', async () => {
      const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { cookie: cookie({ host: 'hooli.test' }) } })
      expect(json(res)).toEqual({
        tenant: 'hooli',
        tenancy: { state: 'tenant', tenantId: 'hooli', host: 'hooli.test', resolver: 'lookup', overridden: { host: 'localhost' } },
      })
    })

    it('resolves a tenant of the header resolver on the request\'s own host', async () => {
      const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { cookie: cookie({ header: 'globex' }) } })
      expect(json(res)).toEqual({
        tenant: 'globex',
        tenancy: { state: 'tenant', tenantId: 'globex', host: 'localhost', rootDomain: 'localhost', resolver: 'header', overridden: { host: 'localhost' } },
      })
    })

    it('replaces a tenant header that the request sends', async () => {
      const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { 'cookie': cookie({ header: 'globex' }), 'x-tenant-id': 'acme' } })
      expect(json(res).tenant).toBe('globex')
    })

    it('runs the resolvers in their order on the overridden values', async () => {
      // A custom domain comes before the header resolver, as in production.
      const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { cookie: cookie({ host: 'acme.test', header: 'globex' }) } })
      expect(json(res).tenancy).toMatchObject({ tenantId: 'acme', resolver: 'customDomain' })
    })

    it('resolves a tenant in the path below an overridden root domain', async () => {
      const res = await fetchWithHost('/acme/api/tenant', 'localhost', { headers: { cookie: cookie({ host: 'example.com' }) } })
      expect(json(res)).toEqual({
        tenant: 'acme',
        tenancy: { state: 'tenant', tenantId: 'acme', host: 'example.com', rootDomain: 'example.com', resolver: 'path', pathPrefix: '/acme', overridden: { host: 'localhost' } },
      })
    })

    it('resolves an overridden apex', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost', { headers: { cookie: cookie({ host: 'example.com' }) } })
      expect(json(res)).toEqual({
        tenant: null,
        tenancy: { state: 'apex', tenantId: null, host: 'example.com', rootDomain: 'example.com', overridden: { host: 'acme.localhost' } },
      })
    })

    it('answers an overridden host that resolves to nothing as an unknown host', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost', { headers: { cookie: cookie({ host: 'nowhere.test' }) } })
      expect(res.status).toBe(404)
      expect(res.body).toContain('Unknown Host')
    })

    it('ignores a cookie that holds no valid override', async () => {
      for (const value of [`${COOKIE}=host%3Dacme.test%2Fadmin`, `${COOKIE}=nonsense`, `${COOKIE}=%E0%A4%A`]) {
        const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { cookie: value } })
        expect(json(res).tenancy).toEqual({ state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' })
      }
    })

    it('leaves requests without the cookie as they are', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost')
      expect(json(res).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.localhost', rootDomain: 'localhost', subdomain: 'acme', resolver: 'subdomain' })
    })

    it('carries the override to an in-process request with tenantFetch', async () => {
      const res = await fetchWithHost('/api/fetch', 'localhost', { headers: { cookie: cookie({ host: 'hooli.test' }) } })
      expect(json(res)).toMatchObject({ tenant: 'hooli', tenancy: { host: 'hooli.test', overridden: { host: 'localhost' } } })
    })

    it('applies to resolveTenancy on an ignored path', async () => {
      const res = await fetchWithHost('/api/ignored', 'localhost', { headers: { cookie: cookie({ host: 'acme.test' }) } })
      expect(json(res).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.test', resolver: 'customDomain', overridden: { host: 'localhost' } })
    })
  })

  describe('primary-host redirects', () => {
    it('redirect a tenant to its primary host without the override', async () => {
      const res = await fetchWithHost('/', 'globex.localhost', { headers: { accept: 'text/html' } })
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('https://globex.test/')
    })

    it('do not happen under the override', async () => {
      const res = await fetchWithHost('/', 'localhost', { headers: { accept: 'text/html', cookie: cookie({ host: 'globex.localhost' }) } })
      expect(res.status).toBe(200)
      expect(res.body).toContain('globex:Globex')
    })
  })

  describe('site config', () => {
    it('takes the origin the browser is on', async () => {
      const port = new URL(url('/')).port
      const res = await fetchWithHost('/api/site', `localhost:${port}`, { headers: { cookie: cookie({ host: 'acme.test' }) } })
      expect(json(res).url).toBe(`http://localhost:${port}`)
    })

    it('keeps the prefix of a tenant in the path', async () => {
      const port = new URL(url('/')).port
      const res = await fetchWithHost('/acme/api/site', `localhost:${port}`, { headers: { cookie: cookie({ host: 'example.com' }) } })
      expect(json(res).url).toBe(`http://localhost:${port}/acme`)
    })

    it('keeps a tenant\'s own site URL', async () => {
      const res = await fetchWithHost('/api/site', 'localhost', { headers: { cookie: cookie({ host: 'globex.test' }) } })
      expect(json(res).url).toBe('https://globex.test')
    })
  })

  describe('cached routes', () => {
    it('keep one entry per override, apart from the real host\'s', async () => {
      const plain = json(await fetchWithHost('/api/cached', 'localhost'))
      expect(plain.tenant).toBeNull()

      const acme = json(await fetchWithHost('/api/cached', 'localhost', { headers: { cookie: cookie({ host: 'acme.test' }) } }))
      expect(acme.tenant).toBe('acme')
      const globex = json(await fetchWithHost('/api/cached', 'localhost', { headers: { cookie: cookie({ host: 'globex.test' }) } }))
      expect(globex.tenant).toBe('globex')

      // Each is a hit on its own entry.
      expect(json(await fetchWithHost('/api/cached', 'localhost', { headers: { cookie: cookie({ host: 'acme.test' }) } }))).toEqual(acme)
      expect(json(await fetchWithHost('/api/cached', 'localhost'))).toEqual(plain)
    })

    it('never read the override\'s header from a client', async () => {
      await fetchWithHost('/api/cached', 'localhost', { headers: { cookie: cookie({ host: 'hooli.test' }) } })
      const plain = json(await fetchWithHost('/api/cached', 'localhost'))
      const forged = json(await fetchWithHost('/api/cached', 'localhost', { headers: { 'x-nuxt-tenancy-override': 'host=hooli.test' } }))
      expect(forged).toEqual(plain)
      expect(forged.tenant).toBeNull()
    })
  })

  describe('in the browser', () => {
    it('opens a tenant through the endpoint, keeps it on navigation and clears it', async () => {
      const page = await createPage()
      const errors: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning')
          errors.push(message.text())
      })
      page.on('pageerror', error => errors.push(error.message))

      await page.goto(urlWithHost('/__tenancy/override?host=hooli.test&to=/', 'localhost'), { waitUntil: 'hydration' })
      expect(new URL(page.url()).pathname).toBe('/')
      expect(await page.textContent('#tenant')).toContain('hooli:Hooli')
      expect(await page.textContent('#overridden')).toContain('hooli.test on localhost')

      // A navigation in the browser fetches its data with the cookie.
      await page.click('#to-about')
      await page.waitForURL(/\/about$/)
      await page.waitForFunction(() => document.querySelector('#fetched')?.textContent?.trim() === 'hooli')
      expect(await page.textContent('#tenant')).toContain('hooli')

      // The cookie holds on this host only.
      await page.goto(urlWithHost('/', 'acme.localhost'), { waitUntil: 'hydration' })
      expect(await page.textContent('#tenant')).toContain('acme:Acme')
      expect(await page.textContent('#overridden')).toContain('no')

      await page.goto(urlWithHost('/__tenancy/override?clear', 'localhost'), { waitUntil: 'hydration' })
      expect(await page.textContent('#tenant')).toContain('none')
      expect(await page.textContent('#overridden')).toContain('no')

      expect(errors.filter(text => /hydration|mismatch/i.test(text))).toEqual([])
      await page.close()
    })
  })
})
