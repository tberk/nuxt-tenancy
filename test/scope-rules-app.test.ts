import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from './utils'
import type { HostResponse } from './utils'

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
      // The rule says 'tenant' and the page 'any': the page cannot widen it.
      expect((await fetchWithHost('/zone/open', 'acme.localhost', html)).status).toBe(200)
      expect((await fetchWithHost('/zone/open', 'localhost', html)).status).toBe(404)
      // The rule says 'tenant' and the page 'apex': no host is inside both.
      for (const host of ['acme.localhost', 'localhost', 'admin.localhost'])
        expect((await fetchWithHost('/zone/apex', host, html)).status).toBe(404)
    })

    it('opens a page below a pattern with a rule that says "any"', async () => {
      for (const host of ['acme.localhost', 'localhost', 'admin.localhost']) {
        const res = await fetchWithHost('/dashboard/public', host, html)
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('dashboard-public')
      }
    })

    it('keeps the route middleware the app names in the same rule', async () => {
      const res = await fetchWithHost('/guarded', 'acme.localhost', html)
      expect(res.status).toBe(200)
      expect(text(res, 'mark')).toBe('marked')
      expect((await fetchWithHost('/guarded', 'localhost', html)).status).toBe(404)
    })

    it('reads a rule that a page sets with defineRouteRules', async () => {
      expect(text(await fetchWithHost('/inline', 'acme.localhost', html), 'page')).toBe('inline')
      expect((await fetchWithHost('/inline', 'localhost', html)).status).toBe(404)
    })

    it('answers a page outside the scope of a rule like a page that does not exist', async () => {
      const scoped = await fetchWithHost('/dashboard?tab=1', 'localhost', html)
      const missing = await fetchWithHost('/missing?tab=1', 'localhost', html)
      expect(scoped.status).toBe(404)
      expect(text(scoped, 'error')).toBe('404')
      expect(text(scoped, 'message')).toBe('Page not found: /dashboard?tab=1')
      expect(text(missing, 'message')).toBe('Page not found: /missing?tab=1')
      // A page that sets its scope itself gets the same answer.
      expect(text(await fetchWithHost('/meta-tenant?tab=1', 'localhost', html), 'message')).toBe('Page not found: /meta-tenant?tab=1')
    })

    it('answers a server route outside its scope like a route that does not exist', async () => {
      const json = { accept: 'application/json' }
      const scoped = await fetchWithHost('/api/tenant/data?tab=1', 'localhost', json)
      const missing = await fetchWithHost('/api/missing?tab=1', 'localhost', json)
      expect(scoped.status).toBe(404)
      expect(missing.status).toBe(404)
      const normalize = (res: HostResponse, path: string) => JSON.parse(res.body.replaceAll(path, '/path'))
      expect(normalize(scoped, '/api/tenant/data')).toEqual(normalize(missing, '/api/missing'))
    })
  })

  describe('as a prerendered file', () => {
    it('serves the prerendered file of a page with a rule to every host', async () => {
      for (const host of ['acme.localhost', 'localhost']) {
        const res = await fetchWithHost('/dashboard/static', host, html)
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
      expect((await tenant.page.textContent('#tenant'))?.trim()).toBe('acme')
      await backToLinks(tenant.page)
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
