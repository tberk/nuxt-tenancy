import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

async function getSite(host: string, headers?: Record<string, string>, path = '/api/site') {
  const res = await fetchWithHost(path, host, { headers: headers })
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}

function text(body: string, id: string): string | undefined {
  return new RegExp(`<p id="${id}">([^<]*)</p>`).exec(body)?.[1]?.trim()
}

describe('nuxt-site-config', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/site-config', import.meta.url)),
    // For the prerendered page. Needs Chromium, as test/browser.test.ts does.
    browser: true,
  })

  it('leaves the site config of the apex alone', async () => {
    expect(await getSite('localhost')).toMatchObject({ url: 'https://example.com', name: 'Example', description: 'The apex' })
  })

  it('keeps the configured URL on apex aliases and reserved hosts', async () => {
    for (const host of ['www.localhost', 'admin.localhost'])
      expect(await getSite(host)).toMatchObject({ url: 'https://example.com' })
  })

  it('sets the url to the origin the tenant was requested on', async () => {
    expect(await getSite('globex.localhost')).toMatchObject({ url: 'http://globex.localhost', name: 'Example' })
    expect(await getSite('GLOBEX.localhost:3000')).toMatchObject({ url: 'http://globex.localhost:3000' })
  })

  it('uses https off localhost, as nuxt-site-config does in production', async () => {
    expect(await getSite('initech.test')).toMatchObject({ url: 'https://initech.test' })
  })

  it('does not take the host from an untrusted X-Forwarded-Host', async () => {
    expect(await getSite('globex.localhost', { 'x-forwarded-host': 'evil.com' })).toMatchObject({ url: 'http://globex.localhost' })
  })

  it('applies the site config of a tenant on every host it is served on', async () => {
    const site = { url: 'https://acme.io', name: 'Acme', description: 'The apex', indexable: false, theme: 'red' }
    expect(await getSite('acme.localhost')).toMatchObject(site)
    expect(await getSite('acme.io')).toMatchObject(site)
  })

  it('applies the site config of a tenant from the lookup resolver', async () => {
    expect(await getSite('initech.test')).toMatchObject({ url: 'https://initech.test', name: 'Initech' })
  })

  it('leaves the site config of an unknown host alone', async () => {
    expect(await getSite('evil.com')).toMatchObject({ url: 'https://example.com', name: 'Example' })
  })

  it('is applied before the app\'s own server middleware, which can override it', async () => {
    expect(await getSite('acme.localhost')).toMatchObject({ fromMiddleware: 'Acme' })
    expect(await getSite('acme.localhost', {}, '/api/site?override=1')).toMatchObject({ name: 'Overridden', url: 'https://acme.io' })
  })

  it('reaches useSiteConfig() in pages', async () => {
    const acme = await fetchWithHost('/', 'acme.localhost')
    expect(text(acme.body, 'url')).toBe('https://acme.io')
    expect(text(acme.body, 'name')).toBe('Acme')
    const apex = await fetchWithHost('/', 'localhost')
    expect(text(apex.body, 'url')).toBe('https://example.com')
    expect(text(apex.body, 'name')).toBe('Example')
  })

  it('keeps cached pages apart per tenant', async () => {
    const acme = await fetchWithHost('/cached', 'acme.localhost')
    const globex = await fetchWithHost('/cached', 'globex.localhost')
    const acmeAgain = await fetchWithHost('/cached', 'acme.localhost')
    expect(text(acme.body, 'name')).toBe('Acme')
    expect(text(globex.body, 'url')).toBe('http://globex.localhost')
    expect(text(acmeAgain.body, 'name')).toBe('Acme')
  })

  it('leaves default ports out of the url', async () => {
    expect(await getSite('globex.localhost:80')).toMatchObject({ url: 'http://globex.localhost' })
    expect(await getSite('initech.test:443')).toMatchObject({ url: 'https://initech.test' })
  })

  it('lets a tenant opt out of indexing, but not in', async () => {
    // The site is not indexable, as its env is staging.
    expect(await getSite('localhost')).toMatchObject({ indexable: false })
    expect(await getSite('eager.localhost')).toMatchObject({ indexable: false, url: 'http://eager.localhost' })
    expect(await getSite('acme.localhost')).toMatchObject({ indexable: false })
  })

  it('keeps the url of the site for a tenant from the header resolver', async () => {
    expect(await getSite('localhost', { 'x-tenant-id': 'globex' })).toMatchObject({ url: 'https://example.com' })
    expect(await getSite('localhost', { 'x-tenant-id': 'acme' })).toMatchObject({ url: 'https://acme.io', name: 'Acme' })
  })

  it('answers the browser with the site config of a tenant, and with none on the apex', async () => {
    const acme = JSON.parse((await fetchWithHost('/__tenancy', 'acme.localhost')).body)
    expect(acme.site).toEqual({ url: 'https://acme.io', name: 'Acme', description: 'The apex', env: 'staging', indexable: false, theme: 'red' })
    const apex = JSON.parse((await fetchWithHost('/__tenancy', 'localhost')).body)
    expect(apex).not.toHaveProperty('site')
  })

  it('reads the site config of the tenant after navigating away from a prerendered page', async () => {
    const page = await createPage()
    const target = new URL(url('/prerendered'))
    target.hostname = 'acme.localhost'
    // The browser asks for the tenant once the page has hydrated.
    const resolved = page.waitForResponse(response => response.url().includes('/__tenancy'))
    await page.goto(target.href, { waitUntil: 'hydration' })
    // What is on screen stays as it was prerendered.
    expect((await page.textContent('#name'))?.trim()).toBe('Example')
    await (await resolved).finished()
    await page.click('#home')
    await page.waitForFunction(() => !document.querySelector('#home'))
    expect((await page.textContent('#name'))?.trim()).toBe('Acme')
    expect((await page.textContent('#url'))?.trim()).toBe('https://acme.io')
    await page.close()
  })

  it('renders prerendered pages with the site config of the build', async () => {
    const res = await fetchWithHost('/prerendered', 'acme.localhost')
    expect(text(res.body, 'url')).toBe('https://example.com')
    expect(text(res.body, 'name')).toBe('Example')
  })

  describe('with a tenant in the path', () => {
    it('sets the url to the origin with the tenant\'s prefix', async () => {
      expect(await getSite('localhost', undefined, '/globex/api/site')).toMatchObject({ url: 'http://localhost/globex', name: 'Example' })
      expect(await getSite('localhost:3000', undefined, '/globex/api/site')).toMatchObject({ url: 'http://localhost:3000/globex' })
    })

    it('prefers the url of the tenant\'s own site config', async () => {
      expect(await getSite('localhost', undefined, '/acme/api/site')).toMatchObject({ url: 'https://acme.io', name: 'Acme', indexable: false })
    })

    it('leaves the apex of the root domain alone', async () => {
      expect(await getSite('localhost', { 'x-nuxt-tenancy-path': 'globex' })).toMatchObject({ url: 'https://example.com', name: 'Example' })
    })

    it('renders pages with the site config of the tenant', async () => {
      const res = await fetchWithHost('/globex', 'localhost')
      expect(text(res.body, 'url')).toBe('http://localhost/globex')
    })

    it('keeps cached pages apart per tenant', async () => {
      const globex = await fetchWithHost('/globex/cached', 'localhost')
      const acme = await fetchWithHost('/acme/cached', 'localhost')
      const apex = await fetchWithHost('/cached', 'localhost')
      expect(text(globex.body, 'url')).toBe('http://localhost/globex')
      expect(text(acme.body, 'url')).toBe('https://acme.io')
      expect(text(apex.body, 'url')).toBe('https://example.com')
      expect(text((await fetchWithHost('/globex/cached', 'localhost')).body, 'url')).toBe('http://localhost/globex')
    })
  })
})
