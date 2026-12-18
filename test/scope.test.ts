import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

const html = { accept: 'text/html' }

describe('tenancy route rules and page meta', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/scope', import.meta.url)),
    browser: true,
  })

  async function openPage(path: string, host: string) {
    const page = await createPage()
    const messages: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning')
        messages.push(message.text())
    })
    page.on('pageerror', error => messages.push(error.message))
    const target = new URL(url(path))
    target.hostname = host
    await page.goto(target.href, { waitUntil: 'hydration' })
    return { page, messages }
  }

  type Page = Awaited<ReturnType<typeof openPage>>['page']

  async function follow(page: Page, id: string, expected: string | 404) {
    await page.click(`#to-${id}`)
    if (expected === 404)
      await page.waitForSelector('#error')
    else
      await page.waitForFunction(name => document.querySelector('#page')?.textContent?.trim() === name, expected)
  }

  async function backToLinks(page: Page) {
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
  }

  describe('server routes', () => {
    it('serves tenant, apex, unscoped and "any" routes to the matching hosts', async () => {
      const tenant = await fetchWithHost('/api/tenant', 'acme.localhost')
      expect(tenant.status).toBe(200)
      expect(JSON.parse(tenant.body)).toEqual({ route: 'tenant', tenant: 'acme', state: 'tenant' })
      expect((await fetchWithHost('/api/tenant', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/tenant', 'www.localhost')).status).toBe(404)

      expect(JSON.parse((await fetchWithHost('/api/apex', 'localhost')).body)).toEqual({ route: 'apex', tenant: null, state: 'apex' })
      expect((await fetchWithHost('/api/apex', 'www.localhost')).status).toBe(200)
      expect((await fetchWithHost('/api/apex', 'acme.localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/apex', 'globex.localhost')).status).toBe(404)

      expect(JSON.parse((await fetchWithHost('/api/both', 'acme.localhost')).body)).toMatchObject({ tenant: 'acme' })
      expect(JSON.parse((await fetchWithHost('/api/both', 'localhost')).body)).toMatchObject({ state: 'apex' })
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

    it('ignores the query string and trailing slash as route rules do', async () => {
      expect((await fetchWithHost('/api/tenant?host=acme', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/tenant/', 'localhost')).status).toBe(404)
    })

    it('serves reserved subdomains only unscoped routes and denies unknown hosts', async () => {
      expect((await fetchWithHost('/api/both', 'admin.localhost')).status).toBe(200)
      expect((await fetchWithHost('/api/tenant/open', 'admin.localhost')).status).toBe(200)
      expect((await fetchWithHost('/api/tenant', 'admin.localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/apex', 'admin.localhost')).status).toBe(404)
      expect((await fetchWithHost('/pricing', 'admin.localhost', { headers: html })).status).toBe(404)

      for (const path of ['/api/tenant', '/api/apex', '/api/both']) {
        const res = await fetchWithHost(path, 'evil.test', { headers: { accept: 'application/json' } })
        expect(res.status).toBe(404)
        expect(res.body).toBe('Not Found')
      }
    })

    it('keeps /__tenancy and ignored paths unscoped', async () => {
      expect((await fetchWithHost('/__tenancy', 'localhost')).status).toBe(200)
      expect((await fetchWithHost('/__tenancy', 'acme.localhost')).status).toBe(200)
      expect((await fetchWithHost('/healthz', 'localhost')).status).toBe(200)
      expect((await fetchWithHost('/healthz', 'evil.test')).status).toBe(200)

      const ignored = await fetchWithHost('/ignored', 'localhost', { headers: html })
      expect(ignored.status).toBe(200)
      expect(text(ignored, 'page')).toBe('ignored')
      expect(text(ignored, 'state')).toBe('unresolved')
    })

    it('enforces scope on tenantFetch calls', async () => {
      expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/tenant', 'acme.localhost')).body)).toEqual({ status: 200, body: { route: 'tenant', tenant: 'acme', state: 'tenant' } })
      expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/apex', 'acme.localhost')).body)).toEqual({ status: 404, body: null })
      expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/tenant', 'localhost')).body)).toEqual({ status: 404, body: null })
    })
  })

  describe('pages on a server render', () => {
    it('enforces route rules on pages, payloads and "any" overrides', async () => {
      for (const path of ['/dashboard', '/dashboard/settings']) {
        const res = await fetchWithHost(path, 'acme.localhost', { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'tenant')).toBe('acme')
        expect((await fetchWithHost(path, 'localhost', { headers: html })).status).toBe(404)
      }
      const pricing = await fetchWithHost('/pricing', 'localhost', { headers: html })
      expect(pricing.status).toBe(200)
      expect(text(pricing, 'page')).toBe('pricing')
      expect((await fetchWithHost('/pricing', 'acme.localhost', { headers: html })).status).toBe(404)

      expect(text(await fetchWithHost('/', 'acme.localhost', { headers: html }), 'state')).toBe('tenant')
      expect(text(await fetchWithHost('/', 'localhost', { headers: html }), 'state')).toBe('apex')

      for (const host of ['acme.localhost', 'localhost', 'admin.localhost']) {
        const res = await fetchWithHost('/dashboard/public', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('dashboard-public')
      }

      expect((await fetchWithHost('/reports', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/reports', 'localhost', { headers: html })).status).toBe(404)
      expect((await fetchWithHost('/reports/_payload.json', 'acme.localhost')).status).toBe(200)
      expect((await fetchWithHost('/reports/_payload.json', 'localhost')).status).toBe(404)
    })

    it.each([
      ['localhost', '/dashboard'],
      ['globex.localhost', '/pricing'],
      ['localhost', '/reports/_payload.json'],
      ['localhost', '/reports/_payload.json/'],
      ['unknown.localhost', '/dashboard'],
      ['localhost', '/api/tenant'],
      ['acme.localhost', '/api/apex'],
      ['admin.localhost', '/api/apex'],
    ])('stops %s%s before scanned and module middleware for both HTML and JSON', async (host, path) => {
      for (const accept of ['text/html', 'application/json']) {
        const res = await fetchWithHost(`${path}?ticket=sample-ticket`, host, { headers: { accept } })
        expect(res.status).toBe(404)
        expect(res.body).toBe('Not Found')
        expect(res.headers['cache-control']).toBe('no-store')
        expect(res.headers['x-stamp']).toBeUndefined()
        expect(res.headers['x-late']).toBeUndefined()
      }
    })

    it('enforces definePageMeta scopes, parent inheritance, child overrides and cached payloads', async () => {
      const tenant = await fetchWithHost('/meta-tenant', 'acme.localhost', { headers: html })
      expect(tenant.status).toBe(200)
      expect(text(tenant, 'page')).toBe('meta-tenant')
      expect(text(tenant, 'tenant')).toBe('acme')
      for (const host of ['localhost', 'www.localhost', 'admin.localhost'])
        expect((await fetchWithHost('/meta-tenant', host, { headers: html })).status).toBe(404)

      for (const host of ['localhost', 'www.localhost']) {
        const res = await fetchWithHost('/meta-apex', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('meta-apex')
      }
      for (const host of ['acme.localhost', 'globex.localhost', 'admin.localhost'])
        expect((await fetchWithHost('/meta-apex', host, { headers: html })).status).toBe(404)

      for (const host of ['localhost', 'acme.localhost', 'admin.localhost'])
        expect(text(await fetchWithHost('/meta-any', host, { headers: html }), 'page')).toBe('meta-any')

      for (const path of ['/account', '/account/billing']) {
        expect(text(await fetchWithHost(path, 'acme.localhost', { headers: html }), 'parent')).toBe('account')
        expect((await fetchWithHost(path, 'localhost', { headers: html })).status).toBe(404)
      }
      for (const host of ['localhost', 'acme.localhost', 'admin.localhost'])
        expect(text(await fetchWithHost('/account/login', host, { headers: html }), 'page')).toBe('account-login')

      expect((await fetchWithHost('/cached', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/cached/_payload.json', 'acme.localhost')).status).toBe(200)
      expect((await fetchWithHost('/cached', 'localhost', { headers: html })).status).toBe(404)
      expect((await fetchWithHost('/cached/_payload.json', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/cached', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/cached/_payload.json', 'acme.localhost')).status).toBe(200)
    })

    it('intersects route rules with page meta and keeps appMiddleware', async () => {
      expect(text(await fetchWithHost('/zone/open', 'acme.localhost'), 'scopes')).toBe('tenant/any')
      expect((await fetchWithHost('/zone/open', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/zone/open', 'localhost', { headers: html })).status).toBe(404)
      for (const host of ['acme.localhost', 'localhost', 'admin.localhost'])
        expect((await fetchWithHost('/zone/apex', host, { headers: html })).status).toBe(404)

      const guarded = await fetchWithHost('/guarded', 'acme.localhost', { headers: html })
      expect(guarded.status).toBe(200)
      expect(text(guarded, 'mark')).toBe('marked')
      expect((await fetchWithHost('/guarded', 'localhost', { headers: html })).status).toBe(404)

      for (const host of ['acme.localhost', 'localhost', 'admin.localhost'])
        expect((await fetchWithHost('/meta-variable', host, { headers: html })).status).toBe(404)
    })

    it('keeps Nuxt’s missing-page error and uses only the path for page meta 404s', async () => {
      const missing = await fetchWithHost('/missing?tab=1', 'localhost', { headers: html })
      expect(missing.status).toBe(404)
      expect(text(missing, 'message')).toBe('Page not found: /missing?tab=1')
      expect(missing.headers['x-stamp']).toBe('apex')
      expect(missing.headers['x-late']).toBe('apex')

      const path = '/meta-apex?ticket=sample-ticket'
      const page = await fetchWithHost(path, 'acme.localhost', { headers: html })
      expect(page.status).toBe(404)
      expect(text(page, 'error')).toBe('404')
      expect(text(page, 'message')).toBe('Page not found: /meta-apex')
      expect(text(page, 'tenant')).toBe('acme')
      expect(page.body).not.toContain('<p id="page">')
      expect(page.headers['x-stamp']).toBe('acme')
      expect(page.headers['x-late']).toBe('tenant')

      const json = await fetchWithHost(path, 'acme.localhost', { headers: { accept: 'application/json' } })
      expect(json.status).toBe(404)
      expect(JSON.parse(json.body)).toMatchObject({ message: 'Page not found: /meta-apex', data: { path: '/meta-apex' } })
    })
  })

  describe('in the browser', () => {
    it('hydrates scoped pages, 404 error pages, clearError and SPA routes', async () => {
      const allowed = await openPage('/meta-tenant', 'acme.localhost')
      expect((await allowed.page.textContent('#page'))?.trim()).toBe('meta-tenant')
      expect(allowed.messages).toEqual([])
      await allowed.page.close()

      const query = await openPage('/meta-tenant?tab=1', 'localhost')
      expect(new URL(query.page.url()).search).toBe('?tab=1')
      expect((await query.page.textContent('#error'))?.trim()).toBe('404')
      expect((await query.page.textContent('#message'))?.trim()).toBe('Page not found: /meta-tenant')
      expect(await query.page.$('#page')).toBeNull()
      expect(query.messages.join(' ')).not.toMatch(/hydration mismatch/i)
      await query.page.click('#clear')
      await query.page.waitForTimeout(150)
      expect(await query.page.locator('#page').count()).toBe(0)
      expect((await query.page.textContent('#message'))?.trim()).toBe('Page not found: /meta-tenant')
      await query.page.close()

      const account = await openPage('/account', 'localhost')
      await account.page.click('#clear')
      await account.page.waitForTimeout(150)
      expect(await account.page.locator('#page').count()).toBe(0)
      expect((await account.page.textContent('#message'))?.trim()).toBe('Page not found: /account')
      await account.page.close()

      for (const [host, scoped] of [['localhost', '/meta-tenant'], ['acme.localhost', '/meta-apex']] as const) {
        const outside = await openPage(scoped, host)
        const missing = await openPage('/missing', host)
        expect(await outside.page.textContent('#message')).toContain(`Page not found: ${scoped}`)
        expect(outside.messages.map(message => message.replaceAll(scoped, '/path'))).toEqual(missing.messages.map(message => message.replaceAll('/missing', '/path')))
        expect(outside.messages.join('\n')).not.toContain('NUXT_E1005')
        await outside.page.close()
        await missing.page.close()
      }

      const spaAllowed = await openPage('/spa', 'acme.localhost')
      await spaAllowed.page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'spa')
      expect((await spaAllowed.page.textContent('#tenant'))?.trim()).toBe('acme')
      expect(spaAllowed.messages).toEqual([])
      await spaAllowed.page.close()

      const spaDenied = await openPage('/spa', 'localhost')
      await spaDenied.page.waitForSelector('#error')
      expect((await spaDenied.page.textContent('#error'))?.trim()).toBe('404')
      expect(await spaDenied.page.$('#page')).toBeNull()
      expect(new URL(spaDenied.page.url()).pathname).toBe('/spa')
      await spaDenied.page.close()
    })

    it('enforces page meta, route rules, middleware and unreadable scopes on tenant navigation', async () => {
      const { page, messages } = await openPage('/links', 'acme.localhost')

      await follow(page, 'meta-tenant', 'meta-tenant')
      expect(new URL(page.url()).pathname).toBe('/meta-tenant')
      await backToLinks(page)

      await follow(page, 'account-billing', 'account-billing')
      await backToLinks(page)

      await follow(page, 'dashboard', 'dashboard')
      expect(await page.textContent('#scopes')).toBe('tenant/-')
      expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
      await backToLinks(page)
      expect(await page.textContent('#scopes')).toBe('-/-')

      await follow(page, 'zone-open', 'zone-open')
      await backToLinks(page)

      await follow(page, 'guarded', 'guarded')
      expect((await page.textContent('#mark'))?.trim()).toBe('marked')
      await backToLinks(page)

      await follow(page, 'meta-apex', 404)
      expect((await page.textContent('#error'))?.trim()).toBe('404')
      expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /meta-apex')
      expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
      expect(await page.$('#page')).toBeNull()
      expect(new URL(page.url()).pathname).toBe('/meta-apex')
      await backToLinks(page)

      await follow(page, 'pricing', 404)
      await backToLinks(page)

      await follow(page, 'zone-apex', 404)
      expect(new URL(page.url()).pathname).toBe('/zone/apex')
      await backToLinks(page)

      // Unreadable build-time scope warns once across repeated navigations.
      await follow(page, 'meta-variable', 404)
      await backToLinks(page)
      await follow(page, 'meta-variable', 404)
      expect(messages.filter(message => message.includes('[nuxt-tenancy]'))).toEqual([
        '[nuxt-tenancy] The page meta "tenancy" of "/meta-variable" must be one of "tenant", "apex", "any". Got "tenants", so the page is served to no host.',
      ])
      expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
      await page.close()
    })

    it('enforces page meta and route rules on apex and reserved navigation', async () => {
      const apex = await openPage('/links', 'localhost')
      await follow(apex.page, 'pricing', 'pricing')
      await backToLinks(apex.page)
      await follow(apex.page, 'dashboard-public', 'dashboard-public')
      await backToLinks(apex.page)
      await follow(apex.page, 'account-login', 'account-login')
      await backToLinks(apex.page)
      expect(apex.messages).toEqual([])

      await follow(apex.page, 'dashboard', 404)
      expect((await apex.page.textContent('#message'))?.trim()).toBe('Page not found: /dashboard')
      expect(new URL(apex.page.url()).pathname).toBe('/dashboard')
      await backToLinks(apex.page)

      await follow(apex.page, 'account-billing', 404)
      expect(new URL(apex.page.url()).pathname).toBe('/account/billing')
      await backToLinks(apex.page)

      await follow(apex.page, 'zone-open', 404)
      await backToLinks(apex.page)

      await follow(apex.page, 'guarded', 404)
      await backToLinks(apex.page)

      await follow(apex.page, 'private-query', 404)
      expect((await apex.page.textContent('#message'))?.trim()).toBe('Page not found: /meta-tenant')
      await apex.page.close()

      const reserved = await openPage('/links', 'admin.localhost')
      await follow(reserved.page, 'meta-any', 'meta-any')
      await backToLinks(reserved.page)
      await follow(reserved.page, 'dashboard-public', 'dashboard-public')
      await backToLinks(reserved.page)
      await follow(reserved.page, 'meta-apex', 404)
      await backToLinks(reserved.page)
      await follow(reserved.page, 'pricing', 404)
      await backToLinks(reserved.page)
      await follow(reserved.page, 'dashboard', 404)
      await reserved.page.close()
    })

    it('checks page meta and route rules on navigation from a prerendered page after bootstrap', async () => {
      const { page, messages } = await openPage('/static-open', 'localhost')
      await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'apex')
      expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
      await follow(page, 'meta-tenant', 404)
      expect(new URL(page.url()).pathname).toBe('/meta-tenant')
      await page.goBack()
      await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'apex')
      await follow(page, 'dashboard', 404)
      expect(new URL(page.url()).pathname).toBe('/dashboard')
      await page.close()
    })
  })
})
