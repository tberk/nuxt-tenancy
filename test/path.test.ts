import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

function href(res: HostResponse, id: string): string | undefined {
  const link = res.body.match(new RegExp(`<a[^>]*id="${id}"[^>]*>`))?.[0]
  return link?.match(/href="([^"]*)"/)?.[1]
}

const html = { accept: 'text/html' }
// The header the server sets for route caches. Clients must not be able to use it.
const forged = { 'x-nuxt-tenancy-path': 'acme' }

describe('tenants in the path', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/path', import.meta.url)),
    browser: true,
  })

  describe('resolution', () => {
    it('finds the tenant in the first path segment of a root domain', async () => {
      const res = await fetchWithHost('/acme/api/tenant', 'localhost')
      expect(JSON.parse(res.body)).toEqual({ tenant: 'acme', prefix: '/acme', path: '/api/tenant', hooked: 'acme' })
      expect(JSON.parse((await fetchWithHost('/acme/api/secret', 'localhost')).body).secret).toBe('acme-server-only-secret')
      expect(JSON.parse((await fetchWithHost('/globex/api/secret', 'localhost')).body).secret).toBeNull()
      expect((await fetchWithHost('/api/secret', 'localhost')).status).toBe(404)
    })

    it('serves the app without the prefix', async () => {
      for (const path of ['/acme', '/acme/', '/acme?x=1']) {
        const res = await fetchWithHost(path, 'localhost')
        expect(text(res, 'tenant')).toBe('acme')
        expect(text(res, 'prefix')).toBe('/acme')
        expect(text(res, 'route')).toBe(path.includes('?') ? '/?x=1' : '/')
      }
    })

    it('keeps the apex for paths that name no tenant', async () => {
      expect(text(await fetchWithHost('/', 'localhost'), 'state')).toBe('apex')
      expect(JSON.parse((await fetchWithHost('/api/tenant', 'localhost')).body).tenant).toBeNull()
      expect((await fetchWithHost('/nope/about', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/acmecorp/about', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/ACME/api/tenant', 'localhost')).status).toBe(404)
    })

    it('works on www of a root domain, which is the apex', async () => {
      expect(JSON.parse((await fetchWithHost('/globex/api/tenant', 'www.example.com')).body)).toMatchObject({ tenant: 'globex', prefix: '/globex', hooked: 'globex' })
      expect(JSON.parse((await fetchWithHost('/api/tenant', 'www.example.com')).body)).toMatchObject({ tenant: null, hooked: 'apex' })
    })

    it('works on every root domain, and only there', async () => {
      expect(JSON.parse((await fetchWithHost('/globex/api/tenant', 'example.com')).body).tenant).toBe('globex')
      // An unknown host stays unknown, whatever its path.
      expect((await fetchWithHost('/acme/api/tenant', 'evil.test')).status).toBe(404)
      // A subdomain is its own tenant, and `/acme/...` is a path of its app.
      expect((await fetchWithHost('/acme/api/tenant', 'globex.localhost')).status).toBe(404)
      expect(JSON.parse((await fetchWithHost('/api/tenant', 'globex.localhost')).body)).toMatchObject({ tenant: 'globex', prefix: null })
    })

    it('does not leave the prefix through dot segments', async () => {
      for (const path of ['/acme/../globex/api/tenant', '/acme/%2e%2e/globex/api/tenant', '/acme/./../globex/api/tenant']) {
        const body = JSON.parse((await fetchWithHost(path, 'localhost')).body)
        // The path is the one of `globex`, as a browser would request it.
        expect(body).toMatchObject({ tenant: 'globex', prefix: '/globex', path: '/api/tenant' })
      }
    })

    it('ignores the internal header from a client', async () => {
      expect(JSON.parse((await fetchWithHost('/api/tenant', 'localhost', { headers: forged })).body).tenant).toBeNull()
      expect(JSON.parse((await fetchWithHost('/globex/api/tenant', 'localhost', { headers: forged })).body).tenant).toBe('globex')
      expect(text(await fetchWithHost('/', 'localhost', { headers: forged }), 'tenant')).toBe('none')
    })

    it('resolves the tenant on ignored paths below a prefix only', async () => {
      expect(JSON.parse((await fetchWithHost('/healthz', 'localhost')).body)).toEqual({ ok: true, tenant: null })
      expect(JSON.parse((await fetchWithHost('/acme/healthz', 'localhost')).body)).toEqual({ ok: true, tenant: 'acme' })
    })

    it('keeps a trailing slash when it removes the prefix', async () => {
      expect(JSON.parse((await fetchWithHost('/acme/api/tenant/', 'localhost')).body).path).toBe('/api/tenant/')
      expect(JSON.parse((await fetchWithHost('/acme/api/tenant', 'localhost')).body).path).toBe('/api/tenant')
    })

    it('answers the tenancy endpoint below the prefix', async () => {
      const body = JSON.parse((await fetchWithHost('/acme/__tenancy', 'localhost')).body)
      expect(body.tenant).toEqual({ id: 'acme', public: { name: 'Acme Corp' } })
      expect(body.tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'localhost', resolver: 'path', rootDomain: 'localhost', pathPrefix: '/acme' })
      expect(JSON.parse((await fetchWithHost('/__tenancy', 'localhost')).body).tenant).toBeNull()
    })
  })

  describe('rendering', () => {
    it('keeps the prefix in links', async () => {
      expect(href(await fetchWithHost('/acme', 'localhost'), 'about')).toBe('/acme/about')
      expect(href(await fetchWithHost('/globex/about', 'localhost'), 'home')).toBe('/globex/')
      expect(href(await fetchWithHost('/', 'localhost'), 'about')).toBe('/about')
    })

    it('fetches the app\'s routes as the tenant while rendering', async () => {
      expect(text(await fetchWithHost('/acme', 'localhost'), 'api')).toBe('acme')
      expect(text(await fetchWithHost('/globex', 'localhost'), 'api')).toBe('globex')
      expect(text(await fetchWithHost('/', 'localhost'), 'api')).toBe('none')
    })

    it('gives the browser the prefix as base URL, and assets without it', async () => {
      const res = await fetchWithHost('/acme/about', 'localhost')
      expect(res.body).toMatch(/baseURL:"\/acme\/"/)
      expect(res.body).toMatch(/cdnURL:"\/"/)
      expect(res.body).toMatch(/<script[^>]*src="\/_nuxt\//)
      const spa = await fetchWithHost('/acme/spa', 'localhost')
      expect(spa.body).toMatch(/baseURL:"\/acme\/"/)
      expect(spa.body).toMatch(/cdnURL:"\/"/)
      const apex = await fetchWithHost('/about', 'localhost')
      expect(apex.body).toMatch(/baseURL:"\/"/)
      expect(apex.body).not.toMatch(/cdnURL:"\/"/)
    })

    it('renders the page with the prefix as the app\'s base URL', async () => {
      const { body } = await fetchWithHost('/acme/base', 'localhost')
      expect(body).toMatch(/<p id="base-url">\s*\/acme\/\s*<\/p>/)
      expect(body).toMatch(/<p id="cdn-url">\s*\/\s*<\/p>/)
      // Not left behind for the next request.
      const apex = (await fetchWithHost('/base', 'localhost')).body
      expect(apex).toMatch(/<p id="base-url">\s*\/\s*<\/p>/)
      expect(apex).toMatch(/<p id="cdn-url">\s*none\s*<\/p>/)
      expect((await fetchWithHost('/globex/base', 'localhost')).body).toMatch(/<p id="base-url">\s*\/globex\/\s*<\/p>/)
    })

    it('keeps each request its own base URL under load', async () => {
      const paths = Array.from({ length: 60 }, (_, index) => ['/acme/base', '/globex/base', '/base'][index % 3]!)
      const bodies = await Promise.all(paths.map(path => fetchWithHost(path, 'localhost')))
      bodies.forEach(({ body }, index) => {
        const expected = ['/acme/', '/globex/', '/'][index % 3]
        expect(body.match(/<p id="base-url">\s*(\S+)\s*<\/p>/)?.[1]).toBe(expected)
      })
    })

    it('does not send server-only tenant data to the browser', async () => {
      expect((await fetchWithHost('/acme', 'localhost')).body).not.toContain('acme-server-only-secret')
    })

    it('renders the error page as the tenant', async () => {
      const res = await fetchWithHost('/acme/missing', 'localhost', { headers: html })
      expect(res.status).toBe(404)
      expect(text(res, 'error')).toBe('404')
      expect(text(res, 'tenant')).toBe('acme')
      expect(href(res, 'home')).toBe('/acme/')
      expect(res.body).toMatch(/baseURL:"\/acme\/"/)
    })

    it('renders the error page of the apex without a tenant', async () => {
      const res = await fetchWithHost('/missing', 'localhost', { headers: { ...html, ...forged } })
      expect(res.status).toBe(404)
      expect(text(res, 'tenant')).toBe('none')
      expect(href(res, 'home')).toBe('/')
    })

    it('answers a 404 for a tenant-only page on the apex', async () => {
      expect((await fetchWithHost('/tenant-only', 'localhost', { headers: html })).status).toBe(404)
      expect(text(await fetchWithHost('/acme/tenant-only', 'localhost', { headers: html }), 'tenant')).toBe('acme')
    })
  })

  describe('redirects', () => {
    it('adds the prefix to a redirect of a server route', async () => {
      const res = await fetchWithHost('/acme/api/redirect', 'localhost')
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('/acme/about?from=api')
    })

    it('adds the prefix to a redirect of a route rule', async () => {
      const res = await fetchWithHost('/acme/old', 'localhost')
      expect(res.headers.location).toBe('/acme/about')
      expect((await fetchWithHost('/old', 'localhost')).headers.location).toBe('/about')
    })

    it('adds the prefix to a redirect of the app', async () => {
      const res = await fetchWithHost('/acme/guarded', 'localhost', { headers: html })
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('/acme/about')
      expect((await fetchWithHost('/guarded', 'localhost', { headers: html })).headers.location).toBe('/about')
    })

    it('leaves a redirect to another origin as it is', async () => {
      const res = await fetchWithHost('/acme/api/redirect?to=external', 'localhost')
      expect(res.headers.location).toBe('https://example.org/login')
    })
  })

  describe('internal calls', () => {
    it('calls routes as the tenant with tenantFetch', async () => {
      const body = JSON.parse((await fetchWithHost('/acme/api/inner', 'localhost')).body)
      expect(body.outer).toBe('acme')
      expect(body.inner).toMatchObject({ tenant: 'acme', prefix: '/acme', path: '/api/tenant' })
      expect(JSON.parse((await fetchWithHost('/api/inner', 'localhost')).body).inner.tenant).toBeNull()
    })
  })

  describe('cached routes', () => {
    it.each([
      ['acme.localhost', '', 'acme', true],
      ['globex.localhost', '', 'globex', false],
      ['localhost', '/acme', 'acme', true],
      ['localhost', '/globex', 'globex', false],
    ] as const)('keeps HTTP and HTTPS renders apart on %s%s', async (host, prefix, tenant, internalFirst) => {
      const direct = (https: boolean) => fetchWithHost(`${prefix}/cached`, host, { headers: https ? { 'x-forwarded-proto': 'https' } : {} })
      const internal = (https: boolean) => fetchWithHost(`${prefix}/api/render`, host, { headers: https ? { 'x-forwarded-proto': 'https' } : {} })
      const first = internalFirst ? internal : direct
      const second = internalFirst ? direct : internal
      const http = await first(false)
      const https = await first(true)
      expect(text(http, 'tenant')).toBe(tenant)
      expect(text(https, 'tenant')).toBe(tenant)
      expect(text(http, 'scheme')).toBe('http:')
      expect(text(https, 'scheme')).toBe('https:')
      expect(text(http, 'render')).not.toBe(text(https, 'render'))
      expect(text(await second(true), 'render')).toBe(text(https, 'render'))
      expect(text(await second(false), 'render')).toBe(text(http, 'render'))
    })

    it('varies by the normalized scheme and falls back to the transport for invalid values', async () => {
      const http = await fetchWithHost('/cached', 'localhost')
      const invalid = await fetchWithHost('/cached', 'localhost', { headers: { 'x-forwarded-proto': 'other' } })
      expect(String(http.headers.vary).toLowerCase()).toContain('x-forwarded-proto')
      expect(text(invalid, 'scheme')).toBe('http:')
      expect(text(invalid, 'render')).toBe(text(http, 'render'))
    })

    it('serves each tenant its own cached page', async () => {
      const acme = await fetchWithHost('/acme/cached', 'localhost')
      const globex = await fetchWithHost('/globex/cached', 'localhost')
      const apex = await fetchWithHost('/cached', 'localhost')
      expect(text(acme, 'tenant')).toBe('acme')
      expect(text(globex, 'tenant')).toBe('globex')
      expect(text(apex, 'tenant')).toBe('none')
      expect(new Set([text(acme, 'render'), text(globex, 'render'), text(apex, 'render')]).size).toBe(3)
    })

    it('still caches per tenant', async () => {
      const first = await fetchWithHost('/acme/cached', 'localhost')
      const second = await fetchWithHost('/acme/cached', 'localhost')
      expect(text(second, 'render')).toBe(text(first, 'render'))
      expect(text(second, 'tenant')).toBe('acme')
    })

    it('keeps tenants on a subdomain apart from tenants in the path', async () => {
      const path = await fetchWithHost('/acme/cached', 'localhost')
      const subdomain = await fetchWithHost('/cached', 'acme.localhost')
      expect(text(subdomain, 'tenant')).toBe('acme')
      expect(text(subdomain, 'render')).not.toBe(text(path, 'render'))
    })

    it('does not serve a tenant\'s cached page for the internal header', async () => {
      const acme = await fetchWithHost('/acme/cached', 'localhost')
      const apex = await fetchWithHost('/cached', 'localhost', { headers: forged })
      expect(text(apex, 'tenant')).toBe('none')
      expect(text(apex, 'render')).not.toBe(text(acme, 'render'))
      const globex = await fetchWithHost('/globex/cached', 'localhost', { headers: forged })
      expect(text(globex, 'tenant')).toBe('globex')
    })

    it('serves each tenant its own cached API response', async () => {
      const acme = JSON.parse((await fetchWithHost('/acme/api/cached', 'localhost')).body)
      const globex = JSON.parse((await fetchWithHost('/globex/api/cached', 'localhost')).body)
      const apex = JSON.parse((await fetchWithHost('/api/cached', 'localhost', { headers: forged })).body)
      expect([acme.tenant, globex.tenant, apex.tenant]).toEqual(['acme', 'globex', null])
      expect(new Set([acme.render, globex.render, apex.render]).size).toBe(3)
      expect(JSON.parse((await fetchWithHost('/acme/api/cached', 'localhost')).body)).toEqual(acme)
    })

    it('keeps a cached API response apart when a page fetches it while rendering', async () => {
      // The page calls `/api/cached` with no prefix, for every tenant.
      expect(text(await fetchWithHost('/acme/cached-fetch', 'localhost'), 'api')).toBe('acme')
      expect(text(await fetchWithHost('/globex/cached-fetch', 'localhost'), 'api')).toBe('globex')
      expect(text(await fetchWithHost('/cached-fetch', 'localhost'), 'api')).toBe('none')
      expect(text(await fetchWithHost('/acme/cached-fetch', 'localhost'), 'api')).toBe('acme')
    })

    it('does not tell caches to vary by the internal header', async () => {
      const res = await fetchWithHost('/acme/cached', 'localhost')
      expect(String(res.headers.vary ?? '').toLowerCase()).not.toContain('x-nuxt-tenancy-path')
    })
  })

  describe('in the browser', () => {
    async function read(page: { textContent: (selector: string) => Promise<string | null> }, selector: string) {
      return (await page.textContent(selector))?.trim()
    }

    async function openPage(path: string) {
      const page = await createPage()
      // Counts the links that scripts write, from before the app starts.
      await page.addInitScript(() => {
        const set = Element.prototype.setAttribute
        const win = window as unknown as { hrefWrites: number }
        win.hrefWrites = 0
        Element.prototype.setAttribute = function (name: string, value: string) {
          if (name === 'href')
            win.hrefWrites++
          return set.call(this, name, value)
        }
      })
      const messages: string[] = []
      const requests: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning')
          messages.push(message.text())
      })
      page.on('pageerror', error => messages.push(error.message))
      page.on('request', request => requests.push(new URL(request.url()).pathname))
      const target = new URL(url(path))
      target.hostname = 'localhost'
      await page.goto(target.href, { waitUntil: 'hydration' })
      return { page, messages, requests }
    }

    it('hydrates a tenant page without a mismatch', async () => {
      const { page, messages } = await openPage('/acme')
      expect(await read(page, '#tenant')).toBe('acme')
      expect(await read(page, '#route')).toBe('/')
      expect(messages).toEqual([])
      await page.close()
    })

    it('navigates below the prefix', async () => {
      const { page, messages } = await openPage('/acme')
      await page.click('#about')
      await page.waitForSelector('#page')
      expect(new URL(page.url()).pathname).toBe('/acme/about')
      expect(await read(page, '#tenant')).toBe('acme')
      expect(await read(page, '#route')).toBe('/about')
      await page.click('#go')
      await page.waitForSelector('#prefix')
      expect(new URL(page.url()).pathname).toBe('/acme/')
      expect(messages).toEqual([])
      await page.close()
    })

    it('calls the app\'s routes below the prefix', async () => {
      const { page, requests } = await openPage('/acme/about')
      await page.click('#load')
      await page.waitForFunction(() => document.querySelector('#fetched')?.textContent?.trim() !== 'pending')
      expect(await read(page, '#fetched')).toBe('acme')
      expect(requests).toContain('/acme/api/tenant')
      await page.close()
    })

    it('loads build assets without the prefix', async () => {
      const { page, requests } = await openPage('/acme')
      await page.click('#about')
      await page.waitForSelector('#page')
      expect(requests.filter(path => path.includes('/_nuxt/')).every(path => path.startsWith('/_nuxt/'))).toBe(true)
      await page.close()
    })

    it('resolves the tenant on a page without server rendering', async () => {
      const { page, messages, requests } = await openPage('/acme/spa')
      await page.waitForFunction(() => document.querySelector('#tenant')?.textContent?.trim() === 'acme')
      expect(await read(page, '#route')).toBe('/spa')
      expect(await read(page, '#api')).toBe('acme')
      expect(requests).toContain('/acme/__tenancy')
      expect(await page.getAttribute('#about', 'href')).toBe('/acme/about')
      expect(messages).toEqual([])
      await page.close()
    })

    it('hydrates a cached page as the tenant', async () => {
      const { page, messages, requests } = await openPage('/acme/cached')
      expect(await read(page, '#tenant')).toBe('acme')
      // The payload of a cached page is a request of its own.
      expect(requests.filter(path => path.endsWith('_payload.json')).every(path => path.startsWith('/acme/'))).toBe(true)
      expect(messages).toEqual([])
      await page.close()
    })

    it('renders the base URL the same on the server and in the browser', async () => {
      const { page, messages } = await openPage('/acme/base')
      expect(await read(page, '#base-url')).toBe('/acme/')
      expect(messages).toEqual([])
      await page.close()
    })

    it('keeps a prerendered page below the prefix', async () => {
      const { page, messages, requests } = await openPage('/acme/prerendered')
      await page.waitForFunction(() => document.querySelector('#tenant')?.textContent?.trim() === 'acme')
      expect(new URL(page.url()).pathname).toBe('/acme/prerendered')
      expect(await read(page, '#route')).toBe('/prerendered')
      // The file's links carry the prefix once the page has hydrated, so a
      // link opened in a new tab or copied stays with the tenant. Links that
      // the app writes itself are left as they are, as on rendered pages.
      expect(await page.getAttribute('#about', 'href')).toBe('/acme/about')
      expect(await page.getAttribute('#plain', 'href')).toBe('/about')
      expect(await page.getAttribute('#nested', 'href')).toBe('/acme/about')
      expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__NUXT_TENANCY_PREFIX__)).toBe('/acme')
      await page.click('#call')
      await page.waitForFunction(() => document.querySelector('#api')?.textContent?.trim() === 'acme')
      expect(requests).toContain('/acme/api/tenant')
      await page.click('#about')
      await page.waitForURL('**/acme/about')
      expect(await read(page, '#tenant')).toBe('acme')
      expect(messages).toEqual([])
      await page.close()
    })

    it('keeps a prerendered page of the apex as it is', async () => {
      const { page, messages } = await openPage('/prerendered')
      await page.waitForFunction(() => document.querySelector('#state') || document.querySelector('#tenant'))
      expect(new URL(page.url()).pathname).toBe('/prerendered')
      expect(await read(page, '#tenant')).toBe('none')
      expect(await page.getAttribute('#about', 'href')).toBe('/about')
      // Without a prefix, the page's links are not walked, let alone written.
      expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__NUXT_TENANCY_PREFIX__)).toBeUndefined()
      expect(await page.getAttribute('#client-href', 'href')).toBe('/server')
      expect(await page.evaluate(() => (window as unknown as { hrefWrites: number }).hrefWrites)).toBe(0)
      expect(messages).toEqual([])
      await page.close()
    })

    it('keeps the apex as it is', async () => {
      const { page, messages } = await openPage('/about')
      await page.click('#load')
      await page.waitForFunction(() => document.querySelector('#fetched')?.textContent?.trim() !== 'pending')
      expect(await read(page, '#fetched')).toBe('none')
      await page.click('#home')
      await page.waitForSelector('#prefix')
      expect(new URL(page.url()).pathname).toBe('/')
      expect(messages).toEqual([])
      await page.close()
    })
  })
})
