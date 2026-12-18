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

    it('keeps Nuxt’s missing-page error and uses only the path for page meta', async () => {
      const missing = await fetchWithHost('/missing?tab=1', 'localhost', { headers: html })
      expect(missing.status).toBe(404)
      expect(text(missing, 'message')).toBe('Page not found: /missing?tab=1')
      expect(missing.headers['x-stamp']).toBe('apex')
      expect(missing.headers['x-late']).toBe('apex')

      const path = '/meta-apex?ticket=sample-ticket'
      const page = await fetchWithHost(path, 'acme.localhost', { headers: html })
      expect(page.status).toBe(404)
      expect(text(page, 'message')).toBe('Page not found: /meta-apex')
      expect(text(page, 'tenant')).toBe('acme')
      expect(page.headers['x-stamp']).toBe('acme')
      expect(page.headers['x-late']).toBe('tenant')
      const json = await fetchWithHost(path, 'acme.localhost', { headers: { accept: 'application/json' } })
      expect(json.status).toBe(404)
      expect(JSON.parse(json.body)).toMatchObject({ message: 'Page not found: /meta-apex', data: { path: '/meta-apex' } })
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
      const { page, messages } = await openPage('/meta-tenant?tab=1', 'localhost')
      expect(new URL(page.url()).search).toBe('?tab=1')
      expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /meta-tenant')
      expect(messages.join(' ')).not.toMatch(/hydration mismatch/i)
      await page.close()
    })

    it('hydrates with what the 404 of a page that does not exist logs, and no more', async () => {
      for (const [host, scoped] of [['localhost', '/meta-tenant'], ['acme.localhost', '/meta-apex']] as const) {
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
      for (const scoped of ['/account', '/meta-tenant']) {
        const { page } = await openPage(scoped, 'localhost')
        await page.click('#clear')
        await page.waitForTimeout(200)
        expect(await page.locator('#page').count()).toBe(0)
        expect((await page.textContent('#message'))?.trim()).toBe(`Page not found: ${scoped}`)
        await page.close()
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

    it('keeps a reserved subdomain out of pages with a tenant or an apex rule', async () => {
      const { page } = await openPage('/links', 'admin.localhost')
      await follow(page, 'pricing', 404)
      await backToLinks(page)
      await follow(page, 'dashboard', 404)
      await backToLinks(page)
      await follow(page, 'dashboard-public', 'dashboard-public')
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
