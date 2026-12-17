import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { DevtoolsRequest, DevtoolsRequestsResponse, DevtoolsSnapshot, DevtoolsTenantsResponse } from '../src/runtime/shared/devtools'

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

  /** How often the lookup resolver was asked about each host. */
  async function getLookups(): Promise<Record<string, number>> {
    return JSON.parse((await fetchWithHost('/_lookups', 'localhost')).body)
  }

  /** What the dev server recorded, as the Requests view reads it. */
  async function getLog(host = 'localhost'): Promise<DevtoolsRequestsResponse> {
    return JSON.parse((await fetchWithHost('/__tenancy/requests', host)).body)
  }

  /** The newest request to a path on a host. */
  async function findRequest(host: string, path: string): Promise<DevtoolsRequest | undefined> {
    return (await getLog()).requests.find(request => request.host === host && request.path === path)
  }

  const html = { headers: { accept: 'text/html' } }

  describe('the endpoint of the Requests view', () => {
    it.each([
      ['a tenant', 'acme.localhost'],
      ['the apex, which the \'/**\' rule keeps from pages', 'localhost'],
      ['an unknown host', 'initech.localhost'],
      ['a reserved subdomain', 'admin.localhost'],
    ])('answers on %s', async (_, host) => {
      const res = await fetchWithHost('/__tenancy/requests', host)
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(JSON.parse(res.body)).toMatchObject({ version: 4, limit: 100 })
    })

    it('resolves no host and is not recorded itself', async () => {
      // A host of its own, so no other test has asked the resolver about it.
      await fetchWithHost('/__tenancy/requests', 'asks-nothing.localhost')
      const { total } = await getLog('asks-nothing.localhost')
      expect((await getLog('asks-nothing.localhost')).total).toBe(total)
      expect((await getLookups())['asks-nothing.localhost']).toBeUndefined()
      expect((await getLog()).requests.some(request => request.path.startsWith('/__tenancy/requests'))).toBe(false)
    })

    it('answers only GET', async () => {
      expect((await fetchWithHost('/__tenancy/requests', 'acme.localhost', { method: 'POST' })).status).not.toBe(200)
    })

    it('names the resolver order, the root domains and the unknown-host mode, and no other option', async () => {
      expect((await getLog()).options).toEqual({ resolvers: ['customDomain', 'subdomain', 'lookup', 'path'], rootDomains: ['localhost'], unknownHost: '404' })
    })

    it('records the 404 of an unknown host, with each resolver it asked', async () => {
      const res = await fetchWithHost('/nowhere', 'initech.localhost', html)
      expect(res.status).toBe(404)
      const request = await findRequest('initech.localhost', '/nowhere')
      expect(request).toMatchObject({
        method: 'GET',
        tenancy: { state: 'unknown', tenantId: null, host: 'initech.localhost', reason: 'no-match', rootDomain: 'localhost', subdomain: 'initech' },
        carried: false,
        scopes: [],
        outcome: 'unknown-host',
      })
      expect(request!.steps).toEqual([
        { resolver: 'customDomain', result: 'none' },
        { resolver: 'subdomain', result: 'none' },
        { resolver: 'lookup', result: 'none', lookup: { source: expect.stringMatching(/^(?:resolver|memory)$/), duration: expect.any(Number) } },
      ])
      expect(Math.abs(Date.now() - request!.time)).toBeLessThan(60_000)
      // Its error page is a second request for the same visit.
      expect((await getLog()).requests.some(item => item.path === '/__nuxt_error')).toBe(false)
    })

    it('records a failed primary host lookup on the original request', async () => {
      const res = await fetchWithHost('/dashboard', 'alias.localhost', html)
      expect(res.status).toBe(500)
      expect(res.body).toBe('Tenant Resolution Failed')
      expect(res.headers['cache-control']).toBe('no-store')
      expect((await fetchWithHost('/__tenancy/requests', 'localhost')).body).not.toContain('Primary host lookup failed')
      expect(await findRequest('alias.localhost', '/dashboard')).toMatchObject({
        tenancy: { state: 'tenant', tenantId: 'alias' },
        outcome: 'error',
      })
      expect((await fetchWithHost('/dashboard', 'acme.localhost', html)).status).toBe(200)
      expect((await findRequest('acme.localhost', '/dashboard'))?.outcome).toBe('served')
    })

    it('records paths without their query strings, and no tenant data', async () => {
      await fetchWithHost('/dashboard?token=query-secret&next=%2Fprivate', 'acme.localhost', html)
      expect((await findRequest('acme.localhost', '/dashboard'))).toBeDefined()
      const body = (await fetchWithHost('/__tenancy/requests', 'localhost')).body
      expect(body).not.toContain('query-secret')
      expect(body).not.toContain('private')
      expect(body).not.toContain('token')
      // Neither server-only nor public tenant data, and no header or cookie.
      expect(body).not.toContain('secret-plan')
      expect(body).not.toContain('#e11d48')
      expect(body).not.toMatch(/cookie|user-agent|"headers"/i)
    })

    it('records the tenant, the resolver that found it and the ones before it', async () => {
      await fetchWithHost('/', 'globex.localhost', html)
      expect(await findRequest('globex.localhost', '/')).toMatchObject({
        tenancy: { state: 'tenant', tenantId: 'globex', host: 'globex.localhost', resolver: 'subdomain', rootDomain: 'localhost', subdomain: 'globex' },
        steps: [{ resolver: 'customDomain', result: 'none' }, { resolver: 'subdomain', result: 'tenant', tenantId: 'globex' }],
        // The '/' rule is 'any', which the server sees and the app does not.
        scopes: [{ source: 'rule', scope: 'any', valid: true, inScope: true }],
        outcome: 'served',
      })
    })

    it('records how a lookup was answered, and the numbers of its cache', async () => {
      await fetchWithHost('/', 'hooli.localhost', html)
      await fetchWithHost('/settings', 'hooli.localhost', html)
      const request = await findRequest('hooli.localhost', '/settings')
      expect(request!.steps).toEqual([
        { resolver: 'customDomain', result: 'none' },
        { resolver: 'subdomain', result: 'none' },
        { resolver: 'lookup', result: 'tenant', tenantId: 'hooli', lookup: { source: 'memory', duration: expect.any(Number) } },
      ])
      expect(request!.tenancy).toMatchObject({ tenantId: 'hooli', resolver: 'lookup' })

      const { cache } = await getLog()
      expect(cache).toMatchObject({ maxEntries: 1000, pending: 0, maxPending: 1000, maxAge: 60, unknownMaxAge: 10 })
      expect(cache!.entries.hosts).toBeGreaterThanOrEqual(1)
      expect(cache!.lookups.memory).toBeGreaterThanOrEqual(1)
      expect(cache!.lookups.resolver).toBeGreaterThanOrEqual(1)
    })

    it('records the scope of a page from its route rule and from its page meta', async () => {
      expect((await fetchWithHost('/dashboard', 'acme.localhost', html)).status).toBe(200)
      expect(await findRequest('acme.localhost', '/dashboard')).toMatchObject({
        scopes: [
          { source: 'rule', scope: 'tenant', valid: true, inScope: true },
          { source: 'page', scope: 'tenant', valid: true, inScope: true },
        ],
        outcome: 'served',
      })
    })

    it('records the 404 of a route rule, which the server answers before the page', async () => {
      expect((await fetchWithHost('/dashboard', 'localhost', html)).status).toBe(404)
      expect(await findRequest('localhost', '/dashboard')).toMatchObject({
        tenancy: { state: 'apex' },
        scopes: [{ source: 'rule', scope: 'tenant', valid: true, inScope: false }],
        outcome: 'out-of-scope',
      })
    })

    it('records the 404 of a page that only its page meta scopes', async () => {
      expect((await fetchWithHost('/meta-only', 'acme.localhost', html)).status).toBe(404)
      expect(await findRequest('acme.localhost', '/meta-only')).toMatchObject({
        scopes: [
          { source: 'rule', scope: 'any', valid: true, inScope: true },
          { source: 'page', scope: 'apex', valid: true, inScope: false },
        ],
        outcome: 'out-of-scope',
      })
      expect((await fetchWithHost('/meta-only', 'localhost', html)).status).toBe(200)
      expect(await findRequest('localhost', '/meta-only')).toMatchObject({ scopes: [{ source: 'rule' }, { source: 'page', scope: 'apex', inScope: true }], outcome: 'served' })
    })

    it('records a tenant in the path once, with its prefix and the scopes of its page', async () => {
      const { total } = await getLog()
      expect((await fetchWithHost('/acme/dashboard', 'localhost', html)).status).toBe(200)
      const log = await getLog()
      expect(log.total).toBe(total + 1)
      expect(log.requests[0]).toMatchObject({
        host: 'localhost',
        path: '/acme/dashboard',
        tenancy: { state: 'tenant', tenantId: 'acme', host: 'localhost', resolver: 'path', pathPrefix: '/acme' },
        carried: false,
        scopes: [
          { source: 'rule', scope: 'tenant', valid: true, inScope: true },
          { source: 'page', scope: 'tenant', valid: true, inScope: true },
        ],
        outcome: 'served',
      })
      expect(log.requests[0]!.steps.map(step => [step.resolver, step.result])).toEqual([['customDomain', 'none'], ['subdomain', 'none'], ['lookup', 'skipped'], ['path', 'tenant']])
    })

    it('records the 404 of a tenant in the path outside the scope of a route', async () => {
      expect((await fetchWithHost('/acme/pricing', 'localhost', html)).status).toBe(404)
      expect(await findRequest('localhost', '/acme/pricing')).toMatchObject({
        tenancy: { tenantId: 'acme', pathPrefix: '/acme' },
        scopes: [{ source: 'rule', scope: 'apex', valid: true, inScope: false }],
        outcome: 'out-of-scope',
      })
    })

    it('records a request under the development override with both hosts', async () => {
      await fetchWithHost('/settings', 'localhost', { headers: { accept: 'text/html', cookie: 'nuxt-tenancy-override=host%3Dhooli.localhost' } })
      expect(await findRequest('localhost', '/settings')).toMatchObject({
        host: 'localhost',
        tenancy: { state: 'tenant', tenantId: 'hooli', host: 'hooli.localhost', resolver: 'lookup', overridden: { host: 'localhost' } },
        outcome: 'served',
      })
    })

    it('leaves the app a function to report the scopes of its page to', async () => {
      // The production and the DevTools-off suites expect none.
      expect(JSON.parse((await fetchWithHost('/_recorded', 'acme.localhost')).body)).toEqual({ recorded: true })
    })

    it('records nothing for an ignored path', async () => {
      const { total } = await getLog()
      await getLookups()
      const log = await getLog()
      expect(log.total).toBe(total)
      expect(log.requests.some(request => request.path === '/_lookups')).toBe(false)
    })
  })

  describe('the endpoint of the Tenants view', () => {
    async function getTenants(host = 'localhost', cookie?: string): Promise<DevtoolsTenantsResponse> {
      return JSON.parse((await fetchWithHost('/__tenancy/tenants', host, cookie ? { headers: { cookie } } : {})).body)
    }

    it.each([
      ['a tenant', 'acme.localhost'],
      ['the apex, which the \'/**\' rule keeps from pages', 'localhost'],
      ['an unknown host', 'initech.localhost'],
      ['a reserved subdomain', 'admin.localhost'],
    ])('answers on %s', async (_, host) => {
      const res = await fetchWithHost('/__tenancy/tenants', host)
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(JSON.parse(res.body)).toMatchObject({ version: 4, host })
    })

    it('names the tenants and custom domains of the options, and the options that place them', async () => {
      expect(await getTenants()).toMatchObject({
        baseURL: '/',
        options: { resolvers: ['customDomain', 'subdomain', 'lookup', 'path'], rootDomains: ['localhost'], apexSubdomains: ['www'], reservedSubdomains: ['admin'], tenantHeader: 'x-tenant-id' },
        tenants: [{ id: 'acme', addresses: [{ subdomain: 'acme' }, { domain: 'acme.test' }] }, { id: 'globex', addresses: [{ subdomain: 'globex' }] }],
        override: { enabled: true, current: null },
      })
    })

    it('lists a tenant of the lookup resolver once the dev server resolved it, and asks no resolver', async () => {
      await fetchWithHost('/', 'hooli.localhost', html)
      const lookups = await getLookups()
      const { seen } = await getTenants()
      expect(seen).toContainEqual({ tenantId: 'hooli', resolver: 'lookup', host: 'hooli.localhost', pathPrefix: null })
      // The tenants of the options are listed by them.
      expect(seen.some(tenant => tenant.tenantId === 'acme' || tenant.tenantId === 'globex')).toBe(false)
      expect(await getLookups()).toEqual(lookups)
    })

    it('resolves no host and is not recorded itself', async () => {
      await fetchWithHost('/__tenancy/tenants', 'asks-nothing-either.localhost')
      expect((await getLookups())['asks-nothing-either.localhost']).toBeUndefined()
      expect((await getLog()).requests.some(request => request.path.startsWith('/__tenancy/tenants'))).toBe(false)
    })

    it('answers the override of the host it is asked on', async () => {
      expect((await getTenants('globex.localhost', 'nuxt-tenancy-override=host%3Dacme.test')).override).toEqual({ enabled: true, current: { host: 'acme.test' } })
      expect((await getTenants('globex.localhost', 'nuxt-tenancy-override=host%3D%2F%2Fbad')).override.current).toBeNull()
    })

    it('holds no tenant data', async () => {
      await fetchWithHost('/', 'hooli.localhost', html)
      const body = (await fetchWithHost('/__tenancy/tenants', 'acme.localhost')).body
      for (const value of ['secret-plan', '#e11d48', 'Acme', 'Hooli', 'public'])
        expect(body).not.toContain(value)
    })

    it('answers only GET', async () => {
      expect((await fetchWithHost('/__tenancy/tenants', 'acme.localhost', { method: 'POST' })).status).not.toBe(200)
    })
  })

  describe('in the browser', () => {
    /**
     * Opens the Tenancy tab in DevTools on the page that is loaded. The dock
     * takes the switch once its connection is up. Its first one opens the
     * panel with the tab loaded behind the overview of DevTools, whose own
     * client can take the panel back while it loads. So the dock is asked
     * until the tab is on screen, and still is a moment later.
     */
    async function openTabOn(page: Awaited<ReturnType<typeof createPage>>) {
      await page.waitForFunction(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__?.docks.entries.some(entry => entry.id === 'nuxt-tenancy'))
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
      await tab.locator('header nav').waitFor()
      return tab
    }

    /** Opens a page on a host, then the Tenancy tab in DevTools. */
    async function openTab(path: string, host: string) {
      const page = await createPage()
      const requests: string[] = []
      await page.goto(urlWithHost(path, host), { waitUntil: 'hydration' })
      // Requests to the app's origin. DevTools also loads icons from elsewhere.
      const origin = new URL(urlWithHost('/', host)).origin
      page.on('request', (request) => {
        const url = new URL(request.url())
        if (url.origin === origin)
          requests.push(url.pathname)
      })
      const tab = await openTabOn(page)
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

    describe('the Tenants view', () => {
      /** Opens the Tenants view of the tab on a page. */
      async function openTenants(path: string, host: string) {
        const opened = await openTab(path, host)
        await opened.tab.locator('[data-testid="view-tenants"]').click()
        await opened.tab.locator('[data-testid="tenants-path"]').waitFor()
        return opened
      }

      /** A way of a tenant's row, by its label. */
      const way = (tab: Awaited<ReturnType<typeof openTenants>>['tab'], tenant: string, label: string) =>
        tab.locator(`li.tenant[data-tenant="${tenant}"] .way`, { hasText: label })

      /** The tenant the app shows once it is on another page. */
      async function shownTenant(page: Awaited<ReturnType<typeof openTenants>>['page']): Promise<string | null> {
        await page.locator('#tenant').waitFor()
        return (await page.locator('#tenant').textContent())?.trim() ?? null
      }

      it('lists the apex, the tenants and the one the dev server looked up, and marks the page', async () => {
        await fetchWithHost('/', 'hooli.localhost', html)
        const { page, tab } = await openTenants('/', 'acme.localhost')
        const rows = await tab.locator('li.tenant').evaluateAll(items => items.map(item => [item.getAttribute('data-tenant'), item.getAttribute('data-source')]))
        expect(rows.slice(0, 3)).toEqual([['', 'apex'], ['acme', 'tenants'], ['globex', 'tenants']])
        expect(rows).toContainEqual(['hooli', 'seen'])
        expect(await tab.locator('li.tenant[data-current]').getAttribute('data-tenant')).toBe('acme')
        expect(await way(tab, 'acme', 'acme.localhost').getAttribute('aria-current')).toBe('page')
        expect(await way(tab, 'acme', 'acme.test').getAttribute('data-via')).toBe('override')
        expect(await way(tab, 'acme', 'localhost/acme').getAttribute('data-via')).toBe('link')
        expect(await tab.locator('body').textContent()).not.toContain('secret-plan')
        await page.close()
      })

      it('switches to a subdomain tenant and keeps the path of the page', async () => {
        const { page, tab } = await openTenants('/settings/help', 'acme.localhost')
        expect((await tab.locator('[data-testid="tenants-path"]').textContent())).toContain('/settings/help')
        await way(tab, 'globex', 'globex.localhost').click()
        await page.waitForURL(url => url.hostname === 'globex.localhost' && url.pathname === '/settings/help')
        const host = await page.waitForFunction(() => (window as unknown as { __NUXT_TENANCY_DEVTOOLS__?: { snapshot: () => DevtoolsSnapshot } }).__NUXT_TENANCY_DEVTOOLS__?.snapshot().state?.tenancy?.tenantId)
        expect(await host.jsonValue()).toBe('globex')
        await page.close()
      })

      it('switches to a custom domain through the override on this host, and clears it', async () => {
        const { page, tab } = await openTenants('/', 'globex.localhost')
        await way(tab, 'acme', 'acme.test').click()
        await page.waitForURL(url => url.hostname === 'globex.localhost' && url.pathname === '/')
        expect(await shownTenant(page)).toBe('acme:Acme')
        expect((await page.context().cookies()).find(cookie => cookie.name === 'nuxt-tenancy-override')).toMatchObject({ domain: 'globex.localhost', value: 'host%3Dacme.test' })

        const again = await openTabOn(page)
        await again.locator('[data-testid="view-tenants"]').click()
        const banner = again.locator('[data-testid="override"]')
        expect((await banner.textContent())?.replace(/\s+/g, ' ')).toContain('resolves globex.localhost as acme.test')
        expect(await again.locator('li.tenant[data-tenant="acme"] .way', { hasText: 'acme.test' }).getAttribute('aria-current')).toBe('page')
        await again.locator('[data-testid="override-clear"]').click()
        await page.waitForURL(url => url.hostname === 'globex.localhost' && url.pathname === '/')
        expect(await shownTenant(page)).toBe('globex:Globex')
        expect((await page.context().cookies()).some(cookie => cookie.name === 'nuxt-tenancy-override')).toBe(false)
        await page.close()
      })

      it('opens the apex home page when keeping the path would switch Acme to Globex', async () => {
        const { page, tab } = await openTenants('/globex/settings', 'acme.localhost')
        expect(await tab.locator('[data-testid="tenants-path"]').textContent()).toContain('/globex/settings')
        const apex = way(tab, '', 'localhost')
        expect(await apex.textContent()).toContain('home page')
        await apex.click()
        await page.waitForURL(url => url.hostname === 'localhost' && url.pathname === '/')
        expect(await shownTenant(page)).toBe('none')
        await page.close()
      })

      it('switches to a tenant in the path, and back to the apex', async () => {
        const { page, tab } = await openTenants('/', 'localhost')
        expect(await tab.locator('li.tenant[data-current]').getAttribute('data-tenant')).toBe('')
        await way(tab, 'globex', 'localhost/globex').click()
        await page.waitForURL(url => url.hostname === 'localhost' && url.pathname === '/globex')
        expect(await shownTenant(page)).toBe('globex:Globex')

        const again = await openTabOn(page)
        await again.locator('[data-testid="view-tenants"]').click()
        await again.locator('li.tenant[data-tenant=""] .way', { hasText: 'localhost' }).click()
        await page.waitForURL(url => url.hostname === 'localhost' && url.pathname === '/')
        expect(await shownTenant(page)).toBe('none')
        await page.close()
      })

      it('opens a host typed in the field, and says what is not one', async () => {
        const { page, tab } = await openTenants('/', 'acme.localhost')
        await tab.locator('[data-testid="open-host-input"]').fill('https://hooli.localhost')
        await tab.locator('[data-testid="open-host"] button[type="submit"]').click()
        expect(await tab.locator('[data-testid="open-host-error"]').textContent()).toContain('is not a host name')

        await tab.locator('[data-testid="open-host-input"]').fill('hooli.localhost')
        await tab.locator('[data-testid="open-host"] button[type="submit"]').click()
        await page.waitForURL(url => url.hostname === 'hooli.localhost')
        expect(await shownTenant(page)).toBe('hooli:Hooli')
        await page.close()
      })
    })

    describe('the Requests view', () => {
      const line = (request: string) => `details[data-request="${request}"]`

      it('asks the dev server only once it is opened', async () => {
        const { page, tab, requests } = await openTab('/', 'acme.localhost')
        // The inspector is the view the tab opens with, and asks nothing.
        expect(await tab.locator('[data-testid="view-inspector"]').getAttribute('aria-current')).toBe('page')
        await page.waitForTimeout(2500)
        expect(requests).not.toContain('/__tenancy/requests')

        await tab.locator('[data-testid="view-requests"]').click()
        await tab.locator('[data-testid="requests-status"]').waitFor()
        expect(requests).toContain('/__tenancy/requests')
        expect(await tab.locator('[data-testid="inspector"]').count()).toBe(0)
        // The page itself, as the server resolved it.
        const own = tab.locator(line('acme.localhost/')).first()
        expect(await own.locator('[data-part="state"]').textContent()).toBe('Tenant')
        expect((await own.locator('[data-part="tenant"]').textContent())?.trim()).toBe('acme by subdomain')
        await page.close()
      })

      it('shows the 404 of an unknown host while the tab is open on another host', async () => {
        const { page, tab } = await openTab('/', 'acme.localhost')
        await tab.locator('[data-testid="view-requests"]').click()
        await tab.locator('[data-testid="requests-status"]').waitFor()
        expect(await tab.locator(line('pied-piper.localhost/launch')).count()).toBe(0)

        // No page of this host can load DevTools: every one is this 404.
        expect((await fetchWithHost('/launch?ref=query-secret', 'pied-piper.localhost', html)).status).toBe(404)
        const request = tab.locator(line('pied-piper.localhost/launch'))
        await request.waitFor({ timeout: 10_000 })
        expect(await request.getAttribute('data-outcome')).toBe('unknown-host')
        expect(await request.locator('[data-part="state"]').textContent()).toBe('Unknown host')
        expect(await request.locator('[data-part="outcome"]').textContent()).toBe('404 Unknown host')
        expect(await request.locator('[data-part="lookup"]').textContent()).toMatch(/^lookup, .+ ms$/)

        await request.locator('summary').click()
        expect((await request.locator('[data-resolver="subdomain"]').textContent())?.replace(/\s+/g, ' ')).toContain('No tenant')
        expect((await request.locator('[data-resolver="lookup"]').textContent())?.replace(/\s+/g, ' ')).toContain('Called the resolver')
        expect((await request.locator('[data-resolver="path"]').textContent())?.replace(/\s+/g, ' ')).toContain('Not reached')
        expect(await tab.locator('body').textContent()).not.toContain('query-secret')
        await page.close()
      })

      it('shows how hosts resolve and the lookup cache, and no tenant data', async () => {
        const { page, tab } = await openTab('/', 'hooli.localhost')
        await tab.locator('[data-testid="view-requests"]').click()
        await tab.locator('[data-testid="setup"]').waitFor()
        const text = async (selector: string) => (await tab.locator(selector).textContent())?.replace(/\s+/g, ' ').trim()
        expect(await text('[data-testid="setup"] [data-row="resolvers"] dd')).toBe('customDomain, then subdomain, then lookup, then path')
        expect(await text('[data-testid="setup"] [data-row="rootDomains"] dd')).toBe('localhost')
        expect(await text('[data-testid="setup"] [data-row="unknownHost"] dd')).toBe('Answered with a 404')
        expect(await text('[data-testid="cache-text"]')).toMatch(/^\d+ of \d+ lookups reused an answer or joined a pending call\.$/)
        expect(await text('[data-testid="cache"] [data-row="found"] dd')).toMatch(/^\d+ hosts?$/)
        const body = await tab.locator('body').textContent()
        expect(body).not.toContain('secret-plan')
        expect(body).not.toContain('Hooli')
        await page.close()
      })

      it('stops asking while it is paused, and filters what it shows', async () => {
        const { page, tab, requests } = await openTab('/', 'acme.localhost')
        await tab.locator('[data-testid="view-requests"]').click()
        await tab.locator('[data-testid="requests-status"]').waitFor()
        await tab.locator('[data-testid="requests-pause"]').click()
        // A request that was on its way when the view was paused.
        await page.waitForTimeout(500)
        const asked = requests.filter(path => path === '/__tenancy/requests').length
        await page.waitForTimeout(4500)
        expect(requests.filter(path => path === '/__tenancy/requests').length).toBe(asked)

        await tab.locator('[data-testid="requests-filter"]').fill('acme.localhost')
        const shown = await tab.locator('details.request').evaluateAll(items => items.map(item => item.getAttribute('data-request') ?? ''))
        expect(shown.length).toBeGreaterThan(0)
        expect(shown.every(request => request.startsWith('acme.localhost/'))).toBe(true)
        await page.close()
      })

      it('opens on its own on a host whose pages are all a 404, and remembers the view', async () => {
        // DevTools never loads on an unknown host, but the tab's own URL does.
        const page = await createPage()
        await page.goto(urlWithHost('/__tenancy/devtools/', 'initech.localhost'))
        await page.locator('[data-testid="problem"]').waitFor()
        await page.locator('[data-testid="view-requests"]').click()
        await page.locator('[data-testid="requests-status"]').waitFor()
        expect(await page.locator('[data-testid="problem"]').count()).toBe(0)

        await page.reload()
        await page.locator('[data-testid="requests-status"]').waitFor()
        expect(await page.locator('[data-testid="view-requests"]').getAttribute('aria-current')).toBe('page')
        await page.close()
      })
    })
  })
})
