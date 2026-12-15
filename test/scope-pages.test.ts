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
 * The scope a page sets with `definePageMeta({ tenancy })`, on a server
 * render and in the browser. The browser tests need Chromium:
 * `pnpm exec playwright-core install chromium`.
 */
describe('the tenancy page meta', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/scope', import.meta.url)),
    browser: true,
  })

  describe('on a server render', () => {
    it('renders a tenant page for tenants only', async () => {
      const res = await fetchWithHost('/meta-tenant', 'acme.localhost', { headers: html })
      expect(res.status).toBe(200)
      expect(text(res, 'page')).toBe('meta-tenant')
      expect(text(res, 'tenant')).toBe('acme')
      for (const host of ['localhost', 'www.localhost', 'admin.localhost'])
        expect((await fetchWithHost('/meta-tenant', host, { headers: html })).status).toBe(404)
    })

    it('renders an apex page for the apex only', async () => {
      for (const host of ['localhost', 'www.localhost']) {
        const res = await fetchWithHost('/meta-apex', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('meta-apex')
      }
      for (const host of ['acme.localhost', 'globex.localhost', 'admin.localhost'])
        expect((await fetchWithHost('/meta-apex', host, { headers: html })).status).toBe(404)
    })

    it('renders a page with the scope "any" for every host', async () => {
      for (const host of ['localhost', 'acme.localhost', 'admin.localhost']) {
        const res = await fetchWithHost('/meta-any', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('meta-any')
      }
    })

    it('renders the app\'s error page, as for a page that does not exist', async () => {
      const res = await fetchWithHost('/meta-apex', 'acme.localhost', { headers: html })
      expect(res.status).toBe(404)
      expect(text(res, 'error')).toBe('404')
      expect(text(res, 'message')).toBe('Page not found: /meta-apex')
      // The error page still knows the tenant it is rendered for.
      expect(text(res, 'tenant')).toBe('acme')
      expect(res.body).not.toContain('<p id="page">')

      const missing = await fetchWithHost('/no-such-page', 'acme.localhost', { headers: html })
      expect(missing.status).toBe(404)
      expect(text(missing, 'message')).toBe('Page not found: /no-such-page')
    })

    it('gives child pages the scope of their parent', async () => {
      for (const path of ['/account', '/account/billing']) {
        const res = await fetchWithHost(path, 'acme.localhost', { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'parent')).toBe('account')
        expect((await fetchWithHost(path, 'localhost', { headers: html })).status).toBe(404)
      }
    })

    it('lets a child page override the scope of its parent', async () => {
      for (const host of ['localhost', 'acme.localhost', 'admin.localhost']) {
        const res = await fetchWithHost('/account/login', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('account-login')
      }
    })

    it('keeps a cached page and its payload to the scope', async () => {
      expect((await fetchWithHost('/cached', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/cached/_payload.json', 'acme.localhost')).status).toBe(200)
      expect((await fetchWithHost('/cached', 'localhost', { headers: html })).status).toBe(404)
      expect((await fetchWithHost('/cached/_payload.json', 'localhost')).status).toBe(404)
      // The cached answers of one side are not served to the other.
      expect((await fetchWithHost('/cached', 'acme.localhost', { headers: html })).status).toBe(200)
      expect((await fetchWithHost('/cached/_payload.json', 'acme.localhost')).status).toBe(200)
    })
  })

  describe('pages rendered without a resolution', () => {
    it('renders a page on an ignored path whatever its scope', async () => {
      const res = await fetchWithHost('/ignored', 'localhost', { headers: html })
      expect(res.status).toBe(200)
      expect(text(res, 'page')).toBe('ignored')
      expect(text(res, 'state')).toBe('unresolved')
    })

    it('prerenders a page with a scope, and serves the file to every host', async () => {
      for (const host of ['acme.localhost', 'localhost']) {
        const res = await fetchWithHost('/static', host, { headers: html })
        expect(res.status).toBe(200)
        expect(text(res, 'page')).toBe('static')
      }
    })
  })

  describe('in the browser', () => {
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

    it('hydrates a page inside its scope without a mismatch', async () => {
      const { page, messages } = await openPage('/meta-tenant', 'acme.localhost')
      expect((await page.textContent('#page'))?.trim()).toBe('meta-tenant')
      expect(messages).toEqual([])
      await page.close()
    })

    it('hydrates the error page of a page outside its scope', async () => {
      const { page, messages } = await openPage('/meta-tenant', 'localhost')
      expect((await page.textContent('#error'))?.trim()).toBe('404')
      expect(await page.$('#page')).toBeNull()
      expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
      await page.close()
    })

    it('navigates to a page inside the scope', async () => {
      const { page, messages } = await openPage('/links', 'acme.localhost')
      await page.click('#to-meta-tenant')
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'meta-tenant')
      expect(new URL(page.url()).pathname).toBe('/meta-tenant')
      await page.goBack()
      await page.click('#to-account-billing')
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'account-billing')
      expect(messages).toEqual([])
      await page.close()
    })

    it('shows the 404 page at the new URL for a page outside the scope', async () => {
      const { page } = await openPage('/links', 'acme.localhost')
      await page.click('#to-meta-apex')
      await page.waitForSelector('#error')
      expect((await page.textContent('#error'))?.trim()).toBe('404')
      expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /meta-apex')
      expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
      expect(await page.$('#page')).toBeNull()
      expect(new URL(page.url()).pathname).toBe('/meta-apex')
      await page.close()
    })

    it('goes back from the 404 page to the page before', async () => {
      const { page } = await openPage('/links', 'acme.localhost')
      await page.click('#to-meta-apex')
      await page.waitForSelector('#error')
      await page.goBack()
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
      expect(new URL(page.url()).pathname).toBe('/links')
      await page.close()
    })

    it('checks the scope of a parent page, and of a child that overrides it', async () => {
      const { page } = await openPage('/links', 'localhost')
      await page.click('#to-account-login')
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'account-login')
      await page.goBack()
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
      await page.click('#to-account-billing')
      await page.waitForSelector('#error')
      expect((await page.textContent('#error'))?.trim()).toBe('404')
      expect(new URL(page.url()).pathname).toBe('/account/billing')
      await page.close()
    })

    it('keeps a reserved subdomain out of tenant and apex pages', async () => {
      const { page } = await openPage('/links', 'admin.localhost')
      await page.click('#to-meta-any')
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'meta-any')
      await page.goBack()
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
      await page.click('#to-meta-apex')
      await page.waitForSelector('#error')
      expect(new URL(page.url()).pathname).toBe('/meta-apex')
      await page.close()
    })

    it('checks navigations from a prerendered page once the tenant has arrived', async () => {
      const { page, messages } = await openPage('/static-open', 'localhost')
      await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'apex')
      expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
      await page.click('#to-meta-tenant')
      await page.waitForSelector('#error')
      expect(new URL(page.url()).pathname).toBe('/meta-tenant')
      await page.close()
    })

    it('renders a page without server rendering inside its scope', async () => {
      const { page, messages } = await openPage('/spa', 'acme.localhost')
      await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'spa')
      expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
      expect(messages).toEqual([])
      await page.close()
    })

    it('shows the 404 page without server rendering outside the scope', async () => {
      const { page } = await openPage('/spa', 'localhost')
      await page.waitForSelector('#error')
      expect((await page.textContent('#error'))?.trim()).toBe('404')
      expect(await page.$('#page')).toBeNull()
      expect(new URL(page.url()).pathname).toBe('/spa')
      await page.close()
    })
  })
})
