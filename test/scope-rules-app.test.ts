import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

const html = { accept: 'text/html' }

/**
 * The `tenancy` route rule on the paths of pages, as the app checks it: on
 * navigation in the browser, next to a scope the page sets itself, and on
 * prerendered pages. The browser tests need Chromium:
 * `pnpm exec playwright-core install chromium`.
 */
describe('the tenancy route rule on pages', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/scope', import.meta.url)),
    browser: true,
  })

  /** Open a page on a host. Chromium resolves `*.localhost` to the loopback address. */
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

  /** Follow a link of the links page, and wait for the page or the 404 it leads to. */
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

  describe('on a server render', () => {
    it('needs the host inside the scope of the rule and of the page', async () => {
      expect(text(await fetchWithHost('/zone/open', 'acme.localhost'), 'scopes')).toBe('tenant/any')
      // The rule says 'tenant' and the page 'any': the page cannot widen it.
      expect((await fetchWithHost('/zone/open', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/zone/open', 'localhost', { headers: html })).status).toBe(404)
      // The rule says 'tenant' and the page 'apex': no host is inside both.
      for (const host of ['acme.localhost', 'localhost', 'admin.localhost'])
        expect((await fetchWithHost('/zone/apex', host, { headers: html })).status).toBe(404)
    })

    it('opens a page below a pattern with a rule that says "any"', async () => {
      for (const host of ['acme.localhost', 'localhost', 'admin.localhost']) {
        const res = await fetchWithHost('/dashboard/public', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('dashboard-public')
      }
    })

    it('keeps the route middleware the app names in the same rule', async () => {
      const res = await fetchWithHost('/guarded', 'acme.localhost', { headers: html })
      expect(res.status).toBe(200)
      expect(text(res, 'mark')).toBe('marked')
      expect((await fetchWithHost('/guarded', 'localhost', { headers: html })).status).toBe(404)
    })

    it('reads a rule that a page sets with defineRouteRules', async () => {
      expect(text(await fetchWithHost('/inline', 'acme.localhost', { headers: html }), 'page')).toBe('inline')
      expect((await fetchWithHost('/inline', 'localhost', { headers: html })).status).toBe(404)
    })

    it('answers a page outside the scope of a rule like a page that does not exist', async () => {
      const scoped = await fetchWithHost('/dashboard?tab=1', 'localhost', { headers: html })
      const missing = await fetchWithHost('/missing?tab=1', 'localhost', { headers: html })
      expect(scoped.status).toBe(404)
      expect(text(scoped, 'error')).toBe('404')
      expect(text(scoped, 'message')).toBe('Page not found: /dashboard')
      expect(text(missing, 'message')).toBe('Page not found: /missing')
      // A page that sets its scope itself gets the same answer.
      expect(text(await fetchWithHost('/meta-tenant?tab=1', 'localhost', { headers: html }), 'message')).toBe('Page not found: /meta-tenant')
    })

    it.each([
      ['localhost', '/dashboard'],
      ['acme.localhost', '/meta-apex'],
      ['globex.localhost', '/pricing'],
      ['localhost', '/reports/_payload.json'],
      ['unknown.localhost', '/dashboard'],
    ])('keeps queries out of the 404 message and path for %s%s', async (host, path) => {
      const target = `${path}?ticket=sample-ticket`
      const unknown = host === 'unknown.localhost'
      const message = unknown ? 'Unknown Host' : `Page not found: ${path}`
      const page = await fetchWithHost(target, host, { headers: html })
      expect(page.status).toBe(404)
      expect(text(page, 'message')).toBe(message)
      expect(page.body).not.toContain('sample-ticket')
      const res = await fetchWithHost(target, host, { headers: { accept: 'application/json' } })
      expect(res.status).toBe(404)
      // Nuxt supplies the request URL independently of the fields we set.
      const { url: _url, ...error } = JSON.parse(res.body)
      expect(JSON.stringify(error)).not.toContain('sample-ticket')
      expect(error.message).toBe(message)
      if (!unknown)
        expect(error.data.path).toBe(path)
    })

    it('answers a server route outside its scope like a route that does not exist', async () => {
      const json = { accept: 'application/json' }
      const scoped = await fetchWithHost('/api/tenant?tab=1', 'localhost', { headers: json })
      const missing = await fetchWithHost('/api/missing?tab=1', 'localhost', { headers: json })
      expect(scoped.status).toBe(404)
      expect(missing.status).toBe(404)
      const normalize = (res: HostResponse, path: string) => JSON.parse(res.body.replaceAll(path, '/path'))
      expect(normalize(scoped, '/api/tenant')).toEqual(normalize(missing, '/api/missing'))
    })
  })

  describe('the headers of the 404', () => {
    /** The headers of a response that say something about the route. */
    function headers(res: HostResponse): Record<string, unknown> {
      const { date: _date, 'content-length': _length, etag: _etag, ...rest } = res.headers
      return rest
    }

    it('are those of a route that does not exist, for server routes', async () => {
      const json = { accept: 'application/json' }
      for (const [host, scoped, stamp] of [['localhost', '/api/tenant', 'apex'], ['acme.localhost', '/api/apex', 'acme'], ['admin.localhost', '/api/apex', 'apex']] as const) {
        const outside = await fetchWithHost(scoped, host, { headers: json })
        const missing = await fetchWithHost('/api/missing', host, { headers: json })
        expect(outside.status).toBe(404)
        expect(headers(outside)).toEqual(headers(missing))
        // The app's own middleware and the middleware of a module that was
        // set up later both ran, with the tenant of the request.
        expect(outside.headers['x-stamp']).toBe(stamp)
        expect(outside.headers['x-late']).toBe(host === 'acme.localhost' ? 'tenant' : 'apex')
      }
    })

    it('are those of a page that does not exist, for pages', async () => {
      for (const [host, scoped] of [['localhost', '/dashboard'], ['acme.localhost', '/pricing'], ['localhost', '/meta-tenant']] as const) {
        const outside = await fetchWithHost(scoped, host, { headers: html })
        const missing = await fetchWithHost('/missing', host, { headers: html })
        expect(outside.status).toBe(404)
        expect(headers(outside)).toEqual(headers(missing))
        expect(outside.headers['x-late']).toBeDefined()
      }
    })
  })

  describe('a scope that the build cannot read', () => {
    it('serves the page to no host', async () => {
      for (const host of ['acme.localhost', 'localhost', 'admin.localhost'])
        expect((await fetchWithHost('/meta-variable', host, { headers: html })).status).toBe(404)
    })

    it('says so in the browser, once', async () => {
      const { page, messages } = await openPage('/links', 'acme.localhost')
      await follow(page, 'meta-variable', 404)
      await backToLinks(page)
      await follow(page, 'meta-variable', 404)
      const warnings = messages.filter(message => message.includes('[nuxt-tenancy]'))
      expect(warnings).toEqual(['[nuxt-tenancy] The page meta "tenancy" of "/meta-variable" must be one of "tenant", "apex", "any". Got "tenants", so the page is served to no host.'])
      await page.close()
    })
  })

  describe('the error page of the server in the browser', () => {
    it('leaves the query and fragment out of the message on client navigation', async () => {
      const { page } = await openPage('/links', 'localhost')
      await follow(page, 'private-query', 404)
      expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /meta-tenant')
      await page.close()
    })

    it('hydrates a scoped 404 without rewriting the address', async () => {
      const { page, messages } = await openPage('/dashboard?tab=1', 'localhost')
      expect(new URL(page.url()).search).toBe('?tab=1')
      expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /dashboard')
      expect(messages.join(' ')).not.toMatch(/hydration mismatch/i)
      await page.close()
    })

    it('hydrates with what the 404 of a page that does not exist logs, and no more', async () => {
      for (const [host, scoped] of [['localhost', '/dashboard'], ['localhost', '/meta-tenant'], ['acme.localhost', '/pricing']] as const) {
        const outside = await openPage(scoped, host)
        const missing = await openPage('/missing', host)
        expect(await outside.page.textContent('#message')).toContain(`Page not found: ${scoped}`)
        expect(outside.messages.map(message => message.replaceAll(scoped, '/path'))).toEqual(missing.messages.map(message => message.replaceAll('/missing', '/path')))
        expect(outside.messages.join('\n')).not.toContain('NUXT_E1005')
        await outside.page.close()
        await missing.page.close()
      }
    })

    it('keeps the page from rendering when the app clears the error and stays', async () => {
      for (const scoped of ['/dashboard', '/meta-tenant']) {
        const { page } = await openPage(scoped, 'localhost')
        await page.click('#clear')
        await page.waitForTimeout(200)
        expect(await page.locator('#page').count()).toBe(0)
        expect((await page.textContent('#message'))?.trim()).toBe(`Page not found: ${scoped}`)
        await page.close()
      }
    })
  })

  describe('as a prerendered file', () => {
    it('serves the prerendered file of a page with a rule to every host', async () => {
      for (const host of ['acme.localhost', 'localhost']) {
        const res = await fetchWithHost('/dashboard/static', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('dashboard-static')
      }
    })
  })

  describe('in the browser', () => {
    it('shows the 404 page at the new URL for a page outside the scope of a rule', async () => {
      const { page } = await openPage('/links', 'localhost')
      await follow(page, 'dashboard', 404)
      expect((await page.textContent('#error'))?.trim()).toBe('404')
      expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /dashboard')
      expect(await page.$('#page')).toBeNull()
      expect(new URL(page.url()).pathname).toBe('/dashboard')
      await backToLinks(page)
      expect(new URL(page.url()).pathname).toBe('/links')
      await page.close()
    })

    it('navigates to the pages inside the scope of a rule', async () => {
      const tenant = await openPage('/links', 'acme.localhost')
      await follow(tenant.page, 'dashboard', 'dashboard')
      expect(await tenant.page.textContent('#scopes')).toBe('tenant/-')
      expect((await tenant.page.textContent('#tenant'))?.trim()).toBe('acme')
      await backToLinks(tenant.page)
      expect(await tenant.page.textContent('#scopes')).toBe('-/-')
      await follow(tenant.page, 'pricing', 404)
      expect(tenant.messages.filter(text => /hydration/i.test(text))).toEqual([])
      await tenant.page.close()

      const apex = await openPage('/links', 'localhost')
      await follow(apex.page, 'pricing', 'pricing')
      expect(apex.messages).toEqual([])
      await apex.page.close()
    })

    it('opens a page below a pattern with a rule that says "any"', async () => {
      const { page, messages } = await openPage('/links', 'localhost')
      await follow(page, 'dashboard-public', 'dashboard-public')
      expect(messages).toEqual([])
      await page.close()
    })

    it('needs the host inside the scope of the rule and of the page', async () => {
      expect(text(await fetchWithHost('/zone/open', 'acme.localhost'), 'scopes')).toBe('tenant/any')
      const apex = await openPage('/links', 'localhost')
      await follow(apex.page, 'zone-open', 404)
      await apex.page.close()

      const tenant = await openPage('/links', 'acme.localhost')
      await follow(tenant.page, 'zone-open', 'zone-open')
      await backToLinks(tenant.page)
      await follow(tenant.page, 'zone-apex', 404)
      expect(new URL(tenant.page.url()).pathname).toBe('/zone/apex')
      await tenant.page.close()
    })

    it('runs the route middleware the app names in the same rule, inside the scope only', async () => {
      const tenant = await openPage('/links', 'acme.localhost')
      await follow(tenant.page, 'guarded', 'guarded')
      expect((await tenant.page.textContent('#mark'))?.trim()).toBe('marked')
      await tenant.page.close()

      const apex = await openPage('/links', 'localhost')
      await follow(apex.page, 'guarded', 404)
      await apex.page.close()
    })

    it('reads a rule that a page sets with defineRouteRules', async () => {
      const apex = await openPage('/links', 'localhost')
      await follow(apex.page, 'inline', 404)
      await apex.page.close()

      const tenant = await openPage('/links', 'acme.localhost')
      await follow(tenant.page, 'inline', 'inline')
      await tenant.page.close()
    })

    it('keeps a reserved subdomain out of pages with a tenant or an apex rule', async () => {
      const { page } = await openPage('/links', 'admin.localhost')
      await follow(page, 'pricing', 404)
      await backToLinks(page)
      await follow(page, 'dashboard', 404)
      await backToLinks(page)
      await follow(page, 'dashboard-public', 'dashboard-public')
      await page.close()
    })

    it.each(['/static', '/dashboard/static'])('shows the 404 page on the prerendered page %s once the tenant has arrived', async (path) => {
      const { page, messages } = await openPage(path, 'localhost')
      await page.waitForSelector('#error')
      expect((await page.textContent('#error'))?.trim()).toBe('404')
      expect((await page.textContent('#message'))?.trim()).toBe(`Page not found: ${path}`)
      expect(await page.$('#page')).toBeNull()
      expect(new URL(page.url()).pathname).toBe(path)
      expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
      await page.close()
    })

    it.each(['/static', '/dashboard/static'])('keeps the prerendered page %s for a host inside its scope', async (path) => {
      const { page, messages } = await openPage(path, 'acme.localhost')
      await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'tenant')
      expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
      expect(await page.$('#error')).toBeNull()
      expect(messages).toEqual([])
      await page.close()
    })

    it('checks the rules of navigations from a prerendered page once the tenant has arrived', async () => {
      const { page, messages } = await openPage('/static-open', 'localhost')
      await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'apex')
      expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
      await follow(page, 'dashboard', 404)
      expect(new URL(page.url()).pathname).toBe('/dashboard')
      await page.close()
    })
  })
})
