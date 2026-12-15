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
      // The dock takes the switch once its connection is up. Its first one
      // opens the panel with the tab loaded behind the overview of DevTools,
      // whose own client can take the panel back while it loads. So the dock
      // is asked until the tab is on screen, and still is a moment later.
      const onScreen = async () => await page.locator(TAB).count() === 1
        && await page.locator(TAB).evaluate(frame => getComputedStyle(frame).pointerEvents !== 'none')
      await expect.poll(async () => {
        if (!await onScreen())
          await page.evaluate(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__!.docks.switchEntry('nuxt-tenancy'))
        if (!await onScreen())
          return false
        await page.waitForTimeout(500)
        return onScreen()
      }, { timeout: 20_000, interval: 250 }).toBe(true)
      const tab = page.frameLocator(TAB)
      await tab.locator('[data-testid="inspector"]').waitFor()
      // The raw snapshot is in a closed disclosure, which still holds its text.
      const snapshot = async (): Promise<DevtoolsSnapshot> => JSON.parse(await tab.locator('[data-testid="snapshot"]').textContent() ?? 'null')
      /** The text of a part of the inspector, by its test id and a selector below it. */
      const text = async (id: string, selector = '') => (await tab.locator(`[data-testid="${id}"] ${selector}`).textContent())?.replace(/\s+/g, ' ').trim()
      /** The value of a row of the resolution or of the public data. */
      const row = (id: string, key: string) => text(id, `[data-row="${key}"] dd`)
      /** The route scope: its path, its verdict, and the scope and result of each source. */
      const scope = async () => ({
        path: await text('route-path'),
        verdict: await text('route-label'),
        rule: [await text('route', '[data-source="rule"] td:nth-child(2)'), await text('route', '[data-source="rule"] td:nth-child(3)')],
        page: [await text('route', '[data-source="page"] td:nth-child(2)'), await text('route', '[data-source="page"] td:nth-child(3)')],
      })
      return { page, tab, snapshot, requests, text, row, scope }
    }

    /** How often the lookup resolver was asked about each host. */
    async function getLookups(): Promise<Record<string, number>> {
      return JSON.parse((await fetchWithHost('/_lookups', 'localhost')).body)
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
        tenant: { id: 'acme', public: { name: 'Acme', color: '#e11d48' } },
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
      expect((await snapshot()).route).toEqual({ path: '/', matched: true, scopes: [], inScope: true })

      await page.click('#to-dashboard')
      await page.waitForSelector('#dashboard')
      await expect.poll(async () => (await snapshot()).route).toEqual({
        path: '/dashboard',
        matched: true,
        scopes: [
          { source: 'rule', scope: 'tenant', valid: true, inScope: true },
          { source: 'page', scope: 'tenant', valid: true, inScope: true },
        ],
        inScope: true,
      })
      await page.close()
    })

    it('finds the route behind the error page of a route outside its scope', async () => {
      const { page, snapshot } = await openTab('/', 'acme.localhost')
      await page.click('#to-pricing')
      await expect.poll(async () => {
        const { route, error } = await snapshot()
        return { route, error }
      }).toEqual({
        route: {
          path: '/pricing',
          matched: true,
          scopes: [
            { source: 'rule', scope: 'apex', valid: true, inScope: false },
            { source: 'page', scope: 'apex', valid: true, inScope: false },
          ],
          inScope: false,
        },
        error: { status: 404 },
      })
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

    describe('the inspector', () => {
      it('shows each tenant its own ID, name and colour, in two browser tabs', async () => {
        const acme = await openTab('/', 'acme.localhost')
        const globex = await openTab('/', 'globex.localhost')
        for (const [tab, id, name, color] of [[acme, 'acme', 'Acme', '#e11d48'], [globex, 'globex', 'Globex', '#2563eb']] as const) {
          expect(await tab.text('state-label')).toBe('Tenant')
          expect(await tab.row('resolution', 'tenant')).toBe(id)
          expect(await tab.row('resolution', 'resolver')).toBe('subdomain')
          expect(await tab.row('resolution', 'host')).toBe(`${id}.localhost`)
          expect(await tab.row('resolution', 'rootDomain')).toBe('localhost')
          expect(await tab.row('resolution', 'subdomain')).toBe(id)
          expect(await tab.row('resolution', 'pathPrefix')).toBe('None')
          expect(await tab.row('public-data', 'name')).toBe(name)
          expect(await tab.row('public-data', 'color')).toBe(color)
        }
        // Neither tab holds anything of the other tenant, nor the server-only plan.
        const [acmeText, globexText] = [await acme.tab.locator('body').textContent(), await globex.tab.locator('body').textContent()]
        expect(acmeText).not.toMatch(/globex|#2563eb/i)
        expect(globexText).not.toMatch(/acme|#e11d48/i)
        expect(acmeText).not.toContain('secret-plan')
        expect(globexText).not.toContain('secret-plan')
        await acme.page.close()
        await globex.page.close()
      })

      it('shows a looked-up tenant without causing a lookup', async () => {
        // The page asks the resolver. The tab reads the page.
        const page = await createPage()
        await page.goto(urlWithHost('/', 'hooli.localhost'), { waitUntil: 'hydration' })
        await page.close()
        const before = (await getLookups())['hooli.localhost']
        expect(before).toBeGreaterThan(0)

        const hooli = await openTab('/', 'hooli.localhost')
        expect(await hooli.row('resolution', 'tenant')).toBe('hooli')
        expect(await hooli.row('resolution', 'resolver')).toBe('lookup')
        expect(await hooli.text('state-text')).toContain('found by the lookup resolver')
        expect(await hooli.row('public-data', 'name')).toBe('Hooli')
        expect(await hooli.tab.locator('body').textContent()).not.toContain('secret-plan')
        // The lookup's answer is cached, so the page asked nothing new either.
        expect((await getLookups())['hooli.localhost']).toBe(before)
        expect(hooli.requests).not.toContain('/__tenancy')
        await hooli.page.close()
      })

      it('shows the scope of each route from each source, on a tenant', async () => {
        const { page, scope, text } = await openTab('/', 'acme.localhost')
        expect(await scope()).toEqual({ path: '/', verdict: 'No scope', rule: ['None', 'Not set'], page: ['None', 'Not set'] })

        await page.click('#to-dashboard')
        await expect.poll(scope).toEqual({ path: '/dashboard', verdict: 'In scope', rule: ['tenant', 'Includes this host'], page: ['tenant', 'Includes this host'] })

        await page.goBack()
        await page.click('#to-settings')
        await expect.poll(scope).toEqual({ path: '/settings', verdict: 'In scope', rule: ['tenant', 'Includes this host'], page: ['None', 'Not set'] })

        // An 'any' rule takes the scope of '/**' away again.
        await page.goBack()
        await page.click('#to-help')
        await expect.poll(scope).toEqual({ path: '/settings/help', verdict: 'No scope', rule: ['None', 'Not set'], page: ['None', 'Not set'] })

        await page.goBack()
        await page.click('#to-pricing')
        await expect.poll(scope).toEqual({ path: '/pricing', verdict: 'Out of scope', rule: ['apex', 'Excludes this host'], page: ['apex', 'Excludes this host'] })
        expect(await text('route-text')).toBe('This host is a tenant, and the route rule scopes the route to \'apex\' and the page meta scopes the route to \'apex\'. The host gets a 404.')
        expect(await text('route-note')).toContain('A 404 error page is up')
        await page.close()
      })

      it('explains the 404 of a page that was loaded outside its scope', async () => {
        // The server rendered the error page, and the browser took it over.
        const { page, scope, text } = await openTab('/dashboard', 'localhost')
        expect(await text('state-label')).toBe('Apex')
        expect(await scope()).toEqual({ path: '/dashboard', verdict: 'Out of scope', rule: ['tenant', 'Excludes this host'], page: ['tenant', 'Excludes this host'] })
        expect(await text('route-text')).toContain('This host is the apex')
        await page.close()
      })

      it('tells a URL that no page matches from one outside its scope', async () => {
        const { scope, text, page } = await openTab('/settings/nope', 'acme.localhost')
        expect(await scope()).toEqual({ path: '/settings/nope', verdict: 'In scope', rule: ['tenant', 'Includes this host'], page: ['None', 'Not set'] })
        expect(await text('route-note')).toContain('no page does, which is a 404 on every host')
        await page.close()
      })

      it('explains the apex', async () => {
        const { page, text, row, scope } = await openTab('/', 'localhost')
        expect(await text('state-label')).toBe('Apex')
        expect(await text('state-text')).toBe('localhost is a root domain. It is the apex, which has no tenant.')
        expect(await row('resolution', 'tenant')).toBe('None')
        expect(await row('resolution', 'resolver')).toBe('None')
        expect(await text('public-data')).toContain('This page has no tenant.')

        await page.click('#to-pricing')
        await expect.poll(scope).toEqual({ path: '/pricing', verdict: 'In scope', rule: ['apex', 'Includes this host'], page: ['apex', 'Includes this host'] })
        await page.close()
      })

      it('explains a reserved subdomain, which the apex scope excludes too', async () => {
        const { page, text, row, scope } = await openTab('/', 'admin.localhost')
        expect(await text('state-label')).toBe('Reserved subdomain')
        expect(await text('state-text')).toContain('admin.localhost is in reservedSubdomains')
        expect(await row('resolution', 'state')).toBe('apex')
        expect(await row('resolution', 'subdomain')).toBe('admin')

        await page.click('#to-pricing')
        await expect.poll(scope).toEqual({ path: '/pricing', verdict: 'Out of scope', rule: ['apex', 'Excludes this host'], page: ['apex', 'Excludes this host'] })
        expect(await text('route-text')).toContain('This host is a reserved subdomain')
        await page.close()
      })

      it('shows the prefix of a tenant in the path', async () => {
        const { page, text, row, scope } = await openTab('/acme/dashboard', 'localhost')
        expect(await text('state-text')).toContain('localhost/acme is the tenant acme, found by the path resolver')
        expect(await row('resolution', 'pathPrefix')).toBe('/acme')
        expect((await scope()).path).toBe('/dashboard')
        await page.close()
      })

      it('keeps the raw snapshot in a closed disclosure', async () => {
        const { page, tab } = await openTab('/', 'acme.localhost')
        expect(await tab.locator('[data-testid="snapshot"]').isVisible()).toBe(false)
        await tab.locator('summary').click()
        await tab.locator('[data-testid="snapshot"]').waitFor({ state: 'visible' })
        await page.close()
      })
    })
  })
})
