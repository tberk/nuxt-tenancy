import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { DevtoolsSnapshot } from '../src/runtime/shared/devtools'

/** The client context of the DevTools v4 dock, as the page holds it. */
interface DockEntry {
  id: string
  type: string
  url: string
  groupId?: string
  category?: string
  title: string
}
interface HubWindow {
  __DEVFRAME_HUB_CLIENT_CONTEXT__?: { docks: { entries: DockEntry[], switchEntry: (id: string) => unknown } }
}

const TAB = 'iframe[src*="/__tenancy/devtools/"]'

/**
 * The Tenancy tab of Nuxt DevTools v4, in `nuxt dev`. The browser tests need
 * Chromium: `pnpm exec playwright-core install chromium`.
 */
describe('the DevTools tab', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/devtools', import.meta.url)),
    dev: true,
    browser: true,
    // DevTools turns itself off under a test runner, which sets these.
    env: { TEST: '', VITEST: '', NODE_ENV: 'development' },
  })

  describe('its URLs', () => {
    // The tab loads on the host of the page DevTools is open on, so it must
    // be answered on every host, whatever its scope.
    it.each([
      ['a tenant', 'acme.localhost'],
      ['the apex, which the \'/**\' rule keeps from pages', 'localhost'],
      ['an unknown host', 'initech.localhost'],
    ])('serves the tab on %s', async (_, host) => {
      const res = await fetchWithHost('/__tenancy/devtools/', host)
      expect(res.status).toBe(200)
      expect(res.body).toContain('<title>Tenancy</title>')
      const icon = await fetchWithHost('/__tenancy/devtools/icon.svg', host)
      expect(icon.status).toBe(200)
      expect(icon.headers['content-type']).toMatch(/^image\/svg\+xml/)
    })

    it('keeps the pages of those hosts scoped', async () => {
      expect((await fetchWithHost('/dashboard', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/', 'initech.localhost')).status).toBe(404)
    })
  })

  describe('in the browser', () => {
    /** Opens a page on a host, then the Tenancy tab in DevTools. */
    async function openTab(path: string, host: string) {
      const page = await createPage()
      const requests: string[] = []
      await page.goto(urlWithHost(path, host), { waitUntil: 'hydration' })
      await page.waitForFunction(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__?.docks.entries.some(entry => entry.id === 'nuxt-tenancy'))
      // Requests to the app's origin. DevTools also loads icons from elsewhere.
      const origin = new URL(urlWithHost('/', host)).origin
      page.on('request', (request) => {
        const url = new URL(request.url())
        if (url.origin === origin)
          requests.push(url.pathname)
      })
      // The dock takes the switch once its connection is up, so it is asked
      // until the tab's iframe is there.
      await expect.poll(async () => {
        await page.evaluate(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__!.docks.switchEntry('nuxt-tenancy'))
        return page.locator(TAB).count()
      }, { timeout: 15_000 }).toBe(1)
      const tab = page.frameLocator(TAB)
      await tab.locator('[data-testid="snapshot"]').waitFor()
      const snapshot = async (): Promise<DevtoolsSnapshot> => JSON.parse(await tab.locator('[data-testid="snapshot"]').textContent() ?? 'null')
      return { page, tab, snapshot, requests }
    }

    it('registers the tab in the Nuxt group', async () => {
      const { page } = await openTab('/', 'acme.localhost')
      const entry = await page.evaluate(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__!.docks.entries.find(entry => entry.id === 'nuxt-tenancy'))
      expect(entry).toMatchObject({ type: 'iframe', url: '/__tenancy/devtools/', groupId: 'nuxt', category: 'modules', title: 'Tenancy' })
      await page.close()
    })

    it('shows the snapshot of each tenant in its own browser tab', async () => {
      const acme = await openTab('/', 'acme.localhost')
      const globex = await openTab('/', 'globex.localhost')
      expect((await acme.snapshot()).state).toEqual({
        tenant: { id: 'acme', public: { name: 'Acme' } },
        tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', resolver: 'subdomain', rootDomain: 'localhost', subdomain: 'acme' },
      })
      expect((await globex.snapshot()).state?.tenant?.id).toBe('globex')
      expect((await acme.snapshot()).state?.tenant?.id).toBe('acme')
      // Server-only tenant data never reaches the browser, so not the tab either.
      expect(await acme.tab.locator('body').textContent()).not.toContain('secret-plan')
      await acme.page.close()
      await globex.page.close()
    })

    it('reads the app without a request', async () => {
      const { page, requests } = await openTab('/', 'acme.localhost')
      // The tab's own page and assets, and nothing of the app.
      expect(requests.length).toBeGreaterThan(0)
      expect(requests.filter(path => !path.startsWith('/__tenancy/devtools/') && !path.startsWith('/_nuxt/') && !path.startsWith('/__'))).toEqual([])
      expect(requests).not.toContain('/__tenancy')
      await page.close()
    })

    it('follows navigation and the scope of the route', async () => {
      const { page, snapshot } = await openTab('/', 'acme.localhost')
      expect((await snapshot()).route).toEqual({ path: '/', scopes: [], inScope: true })

      await page.click('#to-dashboard')
      await page.waitForSelector('#dashboard')
      await expect.poll(async () => (await snapshot()).route).toEqual({
        path: '/dashboard',
        scopes: [
          { source: 'rule', scope: 'tenant', valid: true, inScope: true },
          { source: 'page', scope: 'tenant', valid: true, inScope: true },
        ],
        inScope: true,
      })
      await page.close()
    })

    it('reports the error page of a route outside its scope', async () => {
      const { page, snapshot } = await openTab('/', 'acme.localhost')
      await page.click('#to-pricing')
      await expect.poll(async () => {
        const { route, error } = await snapshot()
        return { route, error }
      }).toEqual({ route: null, error: { status: 404 } })
      await page.close()
    })

    it('shows the apex', async () => {
      const { page, snapshot } = await openTab('/', 'localhost')
      expect((await snapshot()).state).toEqual({
        tenant: null,
        tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' },
      })
      await page.close()
    })

    it('loads without the prefix of a tenant in the path', async () => {
      const { page, snapshot } = await openTab('/acme/', 'localhost')
      expect(await page.locator(TAB).getAttribute('src')).toMatch(/^\/__tenancy\/devtools\/$|\/\/localhost:\d+\/__tenancy\/devtools\/$/)
      const { state, route } = await snapshot()
      expect(state?.tenancy).toMatchObject({ state: 'tenant', tenantId: 'acme', resolver: 'path', pathPrefix: '/acme' })
      expect(route?.path).toBe('/')
      await page.close()
    })

    it('cannot change the app', async () => {
      const { page, tab } = await openTab('/', 'acme.localhost')
      const result = await tab.locator('body').evaluate(() => {
        'use strict'
        const host = (window.parent as unknown as Record<string, { snapshot: () => DevtoolsSnapshot }>).__NUXT_TENANCY_DEVTOOLS__!
        try {
          (host.snapshot().state!.tenant as { id: string }).id = 'globex'
          return 'changed'
        }
        catch (error) {
          return (error as Error).name
        }
      })
      expect(result).toBe('TypeError')
      expect(await page.textContent('#tenant')).toContain('acme:Acme')
      await page.close()
    })
  })
})
