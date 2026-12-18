import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

function href(res: HostResponse, id: string): string | undefined {
  const link = res.body.match(new RegExp(`<a[^>]*id="${id}"[^>]*>`))?.[0]
  return link?.match(/href="([^"]*)"/)?.[1]
}

const html = { accept: 'text/html' }
const hosts = [
  ['acme.localhost', 'acme'],
  ['globex.localhost', 'globex'],
  ['localhost', 'none'],
  ['www.example.com', 'none'],
] as const

describe('one fixed app base for every host', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/fixed-base', import.meta.url)),
    browser: true,
  })

  it('keeps tenant IDs as ordinary route params during concurrent SSR and useFetch', async () => {
    await Promise.all(hosts.flatMap(([host, tenant]) => ['acme', 'globex', 'app'].map(async (workspace) => {
      const route = `/${workspace}/settings?tab=team`
      const res = await fetchWithHost(`/app${route}`, host)
      expect(res.status).toBe(200)
      expect(text(res, 'tenant')).toBe(tenant)
      expect(text(res, 'api')).toBe(tenant)
      expect(text(res, 'workspace')).toBe(workspace)
      expect(text(res, 'route')).toBe(route)
      expect(text(res, 'base-url')).toBe('/app/')
      expect(text(res, 'cdn-url')).toBe('none')
      expect(href(res, 'about')).toBe('/app/about')
      expect(res.body).toContain('baseURL:"/app/"')
      expect(res.body).toMatch(/<script[^>]*src="\/app\/_nuxt\//)
      expect(res.body).not.toContain('acme-server-only-secret')
    })))
  })

  it.each(hosts)('does not remount pages, APIs or bootstrap below a tenant ID on %s', async (host, tenant) => {
    const headers = { ...html, 'x-nuxt-tenancy-path': 'acme' }
    for (const path of ['acme/about', 'globex/api/secret', 'acme/__tenancy']) {
      const res = await fetchWithHost(`/app/${path}`, host, { headers })
      expect(res.status).toBe(404)
      expect(text(res, 'error')).toBe('404')
      expect(text(res, 'tenant')).toBe(tenant)
      expect(href(res, 'home')).toBe('/app/')
    }
    const res = await fetchWithHost('/app/__tenancy', host, { headers })
    expect(res.status).toBe(200)
    const state = JSON.parse(res.body)
    expect(state.tenant?.id ?? 'none').toBe(tenant)
    expect(state.tenancy).not.toHaveProperty('pathPrefix')
    expect(res.body).not.toContain('acme-server-only-secret')
  })

  it('matches the full server route when its first segment repeats the app base', async () => {
    for (const id of ['acme', 'globex']) {
      const res = await fetchWithHost('/app/app/owner', `${id}.localhost`)
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ tenant: id })
    }
    expect((await fetchWithHost('/app/app/owner', 'localhost')).status).toBe(404)
  })

  it('denies an unknown host below the base without rendering', async () => {
    const res = await fetchWithHost('/app/acme/settings', 'unknown.localhost', { headers: html })
    expect(res.status).toBe(404)
    expect(res.body).toBe('Not Found')
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('never uses a workspace to admit an unknown host or the apex to a tenant route', async () => {
    expect((await fetchWithHost('/app/acme/settings', 'unknown.localhost')).status).toBe(404)
    expect((await fetchWithHost('/app/tenant-only', 'localhost')).status).toBe(404)
    expect((await fetchWithHost('/app/api/secret', 'localhost')).status).toBe(404)
    for (const id of ['acme', 'globex']) {
      const host = `${id}.localhost`
      expect(text(await fetchWithHost('/app/tenant-only', host), 'tenant')).toBe(id)
      const secret = await fetchWithHost('/app/api/secret', host)
      expect(JSON.parse(secret.body).secret).toBe(id === 'acme' ? 'acme-server-only-secret' : null)
    }
  })

  it.each(hosts)('lets Nuxt build its own links and leaves explicit Location headers alone on %s', async (host) => {
    expect((await fetchWithHost('/app/guarded', host, { headers: html })).headers.location).toBe('/app/about')
    expect((await fetchWithHost('/app/api/start', host)).headers.location).toBe('/app/about?from=start')
    expect((await fetchWithHost('/app/api/redirect', host)).headers.location).toBe('/about?from=api')
    expect((await fetchWithHost('/app/api/redirect?to=external', host)).headers.location).toBe('https://example.org/login')
  })

  it.each(hosts)('calls ordinary routes through tenantFetch on %s', async (host, tenant) => {
    const res = await fetchWithHost('/app/api/inner', host)
    const id = tenant === 'none' ? null : tenant
    expect(JSON.parse(res.body)).toMatchObject({ outer: id, inner: { tenant: id, hooked: id ?? 'apex' } })
  })

  it.each([
    ['acme.localhost', 'acme', true],
    ['globex.localhost', 'globex', false],
  ] as const)('keeps HTTP and HTTPS renders apart on %s', async (host, tenant, internalFirst) => {
    const direct = (https: boolean) => fetchWithHost('/app/cached', host, { headers: https ? { 'x-forwarded-proto': 'https' } : {} })
    const internal = (https: boolean) => fetchWithHost('/app/api/render', host, { headers: https ? { 'x-forwarded-proto': 'https' } : {} })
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

  it('varies by scheme and rejects invalid trusted values', async () => {
    const http = await fetchWithHost('/app/cached', 'localhost')
    const invalid = await fetchWithHost('/app/cached', 'localhost', { headers: { 'x-forwarded-proto': 'other' } })
    expect(String(http.headers.vary).toLowerCase()).toContain('x-forwarded-proto')
    expect(invalid.status).toBe(404)
  })

  it('shares cached API responses only within the host, independent of the old selector header', async () => {
    const renders = new Set<string>()
    for (const [host, tenant] of hosts) {
      const res = await fetchWithHost('/app/api/cached', host)
      expect(String(res.headers.vary)).not.toContain('x-nuxt-tenancy-path')
      const data = JSON.parse(res.body)
      expect(data.tenant ?? 'none').toBe(tenant)
      renders.add(data.render)
      const hit = await fetchWithHost('/app/api/cached', host, { headers: { 'x-nuxt-tenancy-path': 'globex' } })
      expect(JSON.parse(hit.body)).toEqual(data)
      expect(text(await fetchWithHost('/app/cached-fetch', host), 'api')).toBe(tenant)
    }
    expect(renders.size).toBe(hosts.length)
  })

  it('ships the same working links in prerendered HTML before JavaScript runs', async () => {
    const acme = await fetchWithHost('/app/prerendered', 'acme.localhost')
    const globex = await fetchWithHost('/app/prerendered', 'globex.localhost')
    expect(acme.status).toBe(200)
    expect(globex.body).toBe(acme.body)
    expect(text(acme, 'tenant')).toBe('none')
    expect(href(acme, 'about')).toBe('/app/about')
    expect(href(acme, 'nested')).toBe('/app/about')
    expect(href(acme, 'plain')).toBe('/about')
  })

  it.each(['acme', 'globex'])('hydrates and navigates ordinary workspace routes on %s', async (id) => {
    const page = await createPage()
    const requests: string[] = []
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => ['error', 'warning'].includes(message.type()) && errors.push(message.text()))
    page.on('request', request => requests.push(new URL(request.url()).pathname))
    const local = (path: string) => urlWithHost(path, `${id}.localhost`)
    try {
      await page.goto(local('/app/globex/settings'), { waitUntil: 'hydration' })
      expect((await page.textContent('#tenant'))?.trim()).toBe(id)
      expect((await page.textContent('#base-url'))?.trim()).toBe('/app/')
      expect(await page.getAttribute('#about', 'href')).toBe('/app/about')
      await page.click('#about')
      await page.waitForURL(local('/app/about'))
      expect(await page.getAttribute('#home', 'href')).toBe('/app/')
      await page.click('#load')
      await page.waitForFunction(id => document.querySelector('#fetched')?.textContent?.trim() === id, id)
      await page.click('#go')
      await page.waitForURL(local('/app/'))
      await page.waitForFunction(id => document.querySelector('#api')?.textContent?.trim() === id, id)
      expect(requests).toContain('/app/api/tenant')
      expect(requests.some(path => path.endsWith('/__tenancy'))).toBe(false)
      expect(requests.every(path => path.startsWith('/app/'))).toBe(true)
      expect(errors).toEqual([])
    }
    finally {
      await page.close()
    }
  })

  it.each(['acme', 'globex'])('keeps payloads, SPA bootstrap and shared prerender links under the base on %s', async (id) => {
    const page = await createPage()
    const paths: string[] = []
    page.on('request', request => paths.push(new URL(request.url()).pathname))
    const local = (path: string) => urlWithHost(path, `${id}.localhost`)
    try {
      await page.goto(local('/app/cached'), { waitUntil: 'hydration' })
      expect((await page.textContent('#tenant'))?.trim()).toBe(id)
      expect(paths).toContain('/app/cached/_payload.json')
      expect(paths).not.toContain('/app/__tenancy')

      for (const route of ['spa', 'prerendered']) {
        paths.length = 0
        await page.goto(local(`/app/${route}`), { waitUntil: 'hydration' })
        await page.waitForFunction(id => document.querySelector('#tenant')?.textContent?.trim() === id, id)
        expect(paths.filter(path => path.endsWith('/__tenancy'))).toEqual(['/app/__tenancy'])
        expect(await page.getAttribute('#about', 'href')).toBe('/app/about')
        if (route === 'prerendered') {
          expect(await page.getAttribute('#nested', 'href')).toBe('/app/about')
          expect(await page.getAttribute('#plain', 'href')).toBe('/about')
          await page.click('#call')
        }
        await page.waitForFunction(id => document.querySelector('#api')?.textContent?.trim() === id, id)
      }
    }
    finally {
      await page.close()
    }
  })

  describe('tenantFetchAs below an app base', () => {
    it('rejects malformed hosts and non-local targets', async () => {
      const res = await fetchWithHost('/app/api/as?invalid=1', 'localhost')
      expect(JSON.parse(res.body)).toEqual([true, true, true])
    })

    it.each(['localhost', 'acme.localhost', 'globex.localhost'])('starts independent requests from %s', async (host) => {
      const res = await fetchWithHost('/app/api/as', host, { headers: { cookie: 'visitor=acme', authorization: 'Bearer visitor' } })
      expect(res.status).toBe(200)
      const clean = { task: null, proto: 'https', cookie: null, authorization: null, base: '/app/' }
      expect(JSON.parse(res.body)).toEqual([
        { ...clean, host: 'globex.localhost:3010', id: 'globex' },
        { ...clean, host: 'acme.localhost', id: 'acme' },
        404,
        { ...clean, host: 'localhost', id: null },
        404,
      ])
    })
  })
})
