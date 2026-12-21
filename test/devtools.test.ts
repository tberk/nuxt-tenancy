import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getNitroVersion } from '@nuxt/kit'
import { createPage, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { setupDevtools } from './setup-devtools'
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
  await setupDevtools(fileURLToPath(new URL('./fixtures/devtools', import.meta.url)), true)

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

    it('keeps simulations uncached under a public route header on both hosts', async () => {
      for (const [host, target] of [['acme.localhost', 'globex.localhost'], ['globex.localhost', 'acme.test']] as const) {
        const res = await fetchWithHost('/__tenancy/override?host=' + target, host)
        expect(res.status).toBe(302)
        expect(res.headers['cache-control']).toBe('no-store')
        expect(res.headers['set-cookie']?.toString()).toContain('host%3D' + target)
      }
    })

    it('treats a single trailing slash like the registered development route', async () => {
      const { total } = await getLog()
      for (const host of ['acme.localhost', 'globex.localhost', 'initech.localhost']) {
        for (const path of ['requests/', 'tenants/', 'override/', 'override/?clear']) {
          const res = await fetchWithHost('/__tenancy/' + path, host)
          expect(res.status).toBe(path.endsWith('?clear') ? 302 : 200)
          expect(res.headers['cache-control']).toBe('no-store')
        }
      }
      expect((await getLog()).total).toBe(total)
      expect((await fetchWithHost('/__tenancy/override/?clear', 'localhost', { method: 'POST' })).status).toBe(404)
      expect((await fetchWithHost('/__tenancy/requests/more', 'other.localhost')).status).toBe(404)
      expect(await findRequest('other.localhost', '/__tenancy/requests/more')).toMatchObject({ outcome: 'unknown-host' })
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
      expect(JSON.parse(res.body)).toMatchObject({ version: 8, limit: 100 })
    })

    it('resolves no host and is not recorded itself', async () => {
      // A host of its own, so no other test has asked the resolver about it.
      await fetchWithHost('/__tenancy/requests', 'asks-nothing.localhost')
      const { total } = await getLog('asks-nothing.localhost')
      expect((await getLog('asks-nothing.localhost')).total).toBe(total)
      expect((await getLookups())['asks-nothing.localhost']).toBeUndefined()
      expect((await getLog()).requests.some(request => /^\/__tenancy\/requests\/?$/.test(request.path))).toBe(false)
    })

    it('answers only GET', async () => {
      expect((await fetchWithHost('/__tenancy/requests', 'acme.localhost', { method: 'POST' })).status).not.toBe(200)
    })

    it('names the root domains and the unknown-host mode, and no other option', async () => {
      expect((await getLog()).options).toEqual({ rootDomains: ['localhost'], unknownHost: '404' })
    })

    it('records the 404 of an unknown host, with each resolver it asked', async () => {
      const res = await fetchWithHost('/nowhere', 'initech.localhost', html)
      expect(res.status).toBe(404)
      const request = await findRequest('initech.localhost', '/nowhere')
      expect(request).toMatchObject({
        method: 'GET',
        tenancy: { state: 'unknown', tenantId: null, host: 'initech.localhost', reason: 'no-match', rootDomain: 'localhost', subdomain: 'initech' },
        scopes: [],
        outcome: 'unknown-host',
      })
      expect(request!.steps).toEqual([
        { resolver: 'directory', result: 'none' },
        { resolver: 'lookup', result: 'none', lookup: { source: expect.stringMatching(/^(?:resolver|memory)$/), duration: expect.any(Number) } },
      ])
      expect(Math.abs(Date.now() - request!.time)).toBeLessThan(60_000)
      // An early denial must not dispatch the error page.
      expect((await getLog()).requests.some(item => item.path === '/__nuxt_error')).toBe(false)
    })

    it('denies malformed hosts before lookup with the recorder enabled', async () => {
      // The v3 dev proxy rejects an out-of-range port before the worker.
      // Production tests send the raw invalid authority on both builders.
      const hosts = ['acme..localhost']
      if (getNitroVersion(useTestContext().nuxt!) === 2)
        hosts.push('acme.localhost:99999')
      for (const host of hosts) {
        const res = await fetchWithHost('/dashboard', host, html)
        expect(res.status).toBe(404)
        expect(res.body).toBe('Not Found')
        expect(res.headers['cache-control']).toBe('no-store')
        expect((await getLog()).requests[0]).toMatchObject({
          method: 'GET', tenancy: { state: 'unknown', reason: 'malformed-host' }, steps: [], outcome: 'unknown-host',
        })
      }
    })

    it('records the alias without consulting its SEO destination', async () => {
      const res = await fetchWithHost('/dashboard', 'alias.localhost', html)
      expect(res.status).toBe(200)
      expect(res.headers.location).toBeUndefined()
      expect(await findRequest('alias.localhost', '/dashboard')).toMatchObject({
        tenancy: { state: 'tenant', tenantId: 'alias', address: { domain: 'alias.localhost' }, isPrimary: true },
        outcome: 'served',
      })
      expect((await getLookups())['primary.localhost']).toBeUndefined()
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

    it('records the tenant, its source and the directory decision', async () => {
      await fetchWithHost('/', 'globex.localhost', html)
      expect(await findRequest('globex.localhost', '/')).toMatchObject({
        tenancy: { state: 'tenant', tenantId: 'globex', host: 'globex.localhost', source: 'static', rootDomain: 'localhost', subdomain: 'globex' },
        steps: [{ resolver: 'directory', result: 'tenant', tenantId: 'globex' }],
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
        { resolver: 'directory', result: 'none' },
        { resolver: 'lookup', result: 'tenant', tenantId: 'hooli', lookup: { source: 'memory', duration: expect.any(Number) } },
      ])
      expect(request!.tenancy).toMatchObject({ tenantId: 'hooli', source: 'lookup' })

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

    it('records a request under the development override with both hosts', async () => {
      await fetchWithHost('/settings', 'localhost', { headers: { accept: 'text/html', cookie: 'nuxt-tenancy-override=host%3Dhooli.localhost' } })
      expect(await findRequest('localhost', '/settings')).toMatchObject({
        host: 'localhost',
        tenancy: { state: 'tenant', tenantId: 'hooli', host: 'hooli.localhost', source: 'lookup', overridden: { host: 'localhost' } },
        outcome: 'served',
      })
    })

    it('separates simultaneous simulations and records pinned children without an extra lookup', async () => {
      const hosts = ['acme.test', 'hooli.localhost']
      const results = await Promise.all(hosts.map(host => fetchWithHost('/api/pinned', 'globex.localhost', {
        headers: { cookie: `nuxt-tenancy-override=host%3D${host}; secret=private-cookie`, authorization: 'Bearer private-token' },
      })))
      const log = await getLog()
      for (const [i, id] of ['acme', 'hooli'].entries()) {
        const tenancy = { tenantId: id, host: hosts[i], overridden: { host: 'globex.localhost' } }
        expect(JSON.parse(results[i]!.body)).toMatchObject(tenancy)
        const child = log.requests.find(request => request.path === '/api/owner' && request.tenancy?.tenantId === id)
        expect(child).toMatchObject({ host: 'globex.localhost', pinned: true, steps: [], tenancy, outcome: 'served' })
      }
      expect(JSON.stringify(log)).not.toMatch(/private-cookie|private-token|secret-plan/)
    })

    it('keeps both hostnames on a simulated failure without the resolver exception', async () => {
      const res = await fetchWithHost('/api/owner', 'acme.localhost', { headers: { cookie: 'nuxt-tenancy-override=host%3Dprimary.localhost' } })
      expect(res.status).toBe(500)
      expect(await findRequest('acme.localhost', '/api/owner')).toMatchObject({
        simulatedHost: 'primary.localhost', tenancy: null, outcome: 'error',
      })
      expect(JSON.stringify(await getLog()) + res.body).not.toContain('Primary host lookup failed')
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
      expect(JSON.parse(res.body)).toMatchObject({ version: 8, host })
    })

    it('names the tenants and custom domains of the options, and the options that place them', async () => {
      expect(await getTenants()).toMatchObject({
        baseURL: '/',
        options: { rootDomains: ['localhost'], apexSubdomains: ['www'], reservedSubdomains: ['admin'] },
        tenants: [{ id: 'acme', addresses: [{ subdomain: 'acme' }, { domain: 'acme.test' }] }, { id: 'globex', addresses: [{ subdomain: 'globex' }] }],
        override: { enabled: true, current: null },
      })
    })

    it('lists a tenant of the lookup resolver once the dev server resolved it, and asks no resolver', async () => {
      await fetchWithHost('/', 'hooli.localhost', html)
      const lookups = await getLookups()
      const { seen } = await getTenants()
      expect(seen).toContainEqual({ tenantId: 'hooli', source: 'lookup', host: 'hooli.localhost' })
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
    it('reports pending on a participating SPA from the first Inspector snapshot', async () => {
      const page = await createPage()
      try {
        await page.addInitScript(() => {
          window.addEventListener('nuxt-tenancy:devtools', () => {
            const host = (window as unknown as { __NUXT_TENANCY_DEVTOOLS__: { snapshot: () => DevtoolsSnapshot } }).__NUXT_TENANCY_DEVTOOLS__
            document.body.dataset.initial = host.snapshot().bootstrap
          })
        })
        for (const host of ['acme', 'globex']) {
          await page.goto(urlWithHost('/spa', host + '.localhost'), { waitUntil: 'hydration' })
          expect(await page.getAttribute('body', 'data-initial')).toBe('pending')
          expect(await page.textContent('#spa')).toBe(host)
        }
      }
      finally {
        await page.close()
      }
    })

    /**
     * Opens the Tenancy tab in DevTools on the page that is loaded. The dock
     * takes the switch once its connection is up. Its first one opens the
     * panel with the tab loaded behind the overview of DevTools, whose own
     * client can take the panel back while it loads. Retry the switch until
     * the frame stays active and its navigation can receive a click.
     */
    async function openTabOn(page: Awaited<ReturnType<typeof createPage>>) {
      await page.waitForFunction(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__?.docks.entries.some(entry => entry.id === 'nuxt-tenancy'))
      const tab = page.frameLocator(TAB)
      const onScreen = () => page.locator(TAB).evaluateAll(frames =>
        frames.length === 1 && getComputedStyle(frames[0]!).pointerEvents !== 'none')
      await expect.poll(async () => {
        if (!await onScreen())
          await page.evaluate(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__!.docks.switchEntry('nuxt-tenancy'))
        if (!await onScreen())
          return false
        await page.waitForTimeout(500)
        await tab.locator('[data-testid="view-tenants"]').click({ trial: true, timeout: 1000 })
        return onScreen()
      }, { timeout: 20_000, interval: 200 }).toBe(true)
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

    describe('the inspector', () => {
      it('registers the tab, isolates each tenant without extra requests and keeps the snapshot read-only', async () => {
        const acme = await openTab('/', 'acme.localhost')
        const globex = await openTab('/', 'globex.localhost')
        try {
          const entry = await acme.page.evaluate(() => (window as HubWindow).__DEVFRAME_HUB_CLIENT_CONTEXT__!.docks.entries.find(entry => entry.id === 'nuxt-tenancy'))
          expect(entry).toMatchObject({ type: 'iframe', url: '/__tenancy/devtools/', groupId: 'nuxt', category: 'modules', title: 'Tenancy' })

          // The tab's own page and assets, and nothing of the app.
          expect(acme.requests.length).toBeGreaterThan(0)
          expect(acme.requests.filter(path => !path.startsWith('/__tenancy/devtools/') && !path.startsWith('/_nuxt/') && !path.startsWith('/__'))).toEqual([])
          expect(acme.requests).not.toContain('/__tenancy')

          expect((await acme.snapshot()).state).toEqual({
            tenant: { id: 'acme', public: { name: 'Acme', color: '#e11d48' } },
            tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' },
          })
          expect((await globex.snapshot()).state?.tenant?.id).toBe('globex')

          for (const [tab, id, name, color] of [[acme, 'acme', 'Acme', '#e11d48'], [globex, 'globex', 'Globex', '#2563eb']] as const) {
            expect(await tab.text('state-label')).toBe('Tenant')
            expect(await tab.row('resolution', 'tenant')).toBe(id)
            expect(await tab.row('resolution', 'source')).toBe('static')
            expect(await tab.row('resolution', 'address')).toBe(JSON.stringify({ subdomain: id }))
            expect(await tab.row('resolution', 'isPrimary')).toBe('Yes')
            expect(await tab.row('resolution', 'host')).toBe(`${id}.localhost`)
            expect(await tab.row('resolution', 'rootDomain')).toBe('localhost')
            expect(await tab.row('resolution', 'subdomain')).toBe(id)
            expect(await tab.row('public-data', 'name')).toBe(name)
            expect(await tab.row('public-data', 'color')).toBe(color)
          }

          // Neither tab holds anything of the other tenant, nor the server-only plan.
          const [acmeText, globexText] = [await acme.tab.locator('body').textContent(), await globex.tab.locator('body').textContent()]
          expect(acmeText).not.toMatch(/globex|#2563eb/i)
          expect(globexText).not.toMatch(/acme|#e11d48/i)
          expect(acmeText).not.toContain('secret-plan')
          expect(globexText).not.toContain('secret-plan')

          // The raw snapshot starts inside a closed disclosure.
          expect(await acme.tab.locator('[data-testid="snapshot"]').isVisible()).toBe(false)
          await acme.tab.locator('summary').click()
          await acme.tab.locator('[data-testid="snapshot"]').waitFor({ state: 'visible' })

          // The iframe cannot mutate the host app's tenant snapshot.
          const result = await acme.tab.locator('body').evaluate(() => {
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
          expect(await acme.page.textContent('#tenant')).toContain('acme:Acme')
        }
        finally {
          await acme.page.close()
          await globex.page.close()
        }
      })

      it('shows a looked-up tenant without causing a lookup', async () => {
        // The page asks the resolver. The tab reads the page.
        const page = await createPage()
        await page.goto(urlWithHost('/', 'hooli.localhost'), { waitUntil: 'hydration' })
        await page.close()
        const before = (await getLookups())['hooli.localhost']
        expect(before).toBeGreaterThan(0)

        const hooli = await openTab('/', 'hooli.localhost')
        try {
          expect(await hooli.row('resolution', 'tenant')).toBe('hooli')
          expect(await hooli.row('resolution', 'source')).toBe('lookup')
          expect(await hooli.text('state-text')).toContain('(lookup)')
          expect(await hooli.row('public-data', 'name')).toBe('Hooli')
          expect(await hooli.tab.locator('body').textContent()).not.toContain('secret-plan')
          // The lookup's answer is cached, so the page asked nothing new either.
          expect((await getLookups())['hooli.localhost']).toBe(before)
          expect(hooli.requests).not.toContain('/__tenancy')
        }
        finally {
          await hooli.page.close()
        }
      })

      it('follows navigation and shows the scope of each route from each source, including 404s', async () => {
        const { page, scope, snapshot, text } = await openTab('/', 'acme.localhost')
        try {
          expect((await snapshot()).route).toEqual({ path: '/', matched: true, scopes: [], inScope: true })
          expect(await scope()).toEqual({ path: '/', verdict: 'No scope', rule: ['None', 'Not set'], page: ['None', 'Not set'] })

          await page.click('#to-dashboard')
          await expect.poll(scope).toEqual({ path: '/dashboard', verdict: 'In scope', rule: ['tenant', 'Includes this host'], page: ['tenant', 'Includes this host'] })
          expect((await snapshot()).route).toEqual({
            path: '/dashboard',
            matched: true,
            scopes: [
              { source: 'rule', scope: 'tenant', valid: true, inScope: true },
              { source: 'page', scope: 'tenant', valid: true, inScope: true },
            ],
            inScope: true,
          })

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
          expect(await snapshot()).toMatchObject({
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
          expect(await text('route-text')).toBe('This host is a tenant, and the route rule scopes the route to \'apex\' and the page meta scopes the route to \'apex\'. The host gets a 404.')
          expect(await text('route-note')).toContain('A 404 error page is up')
        }
        finally {
          await page.close()
        }
      })

      it('explains a loaded out-of-scope page and tells an unmatched URL apart', async () => {
        const scoped = await openTab('/meta-only', 'acme.localhost')
        try {
          expect(await scoped.scope()).toEqual({ path: '/meta-only', verdict: 'Out of scope', rule: ['None', 'Not set'], page: ['apex', 'Excludes this host'] })
          expect(await scoped.text('route-text')).toContain('This host is a tenant')
        }
        finally {
          await scoped.page.close()
        }

        const unmatched = await openTab('/settings/nope', 'acme.localhost')
        try {
          expect(await unmatched.scope()).toEqual({ path: '/settings/nope', verdict: 'In scope', rule: ['tenant', 'Includes this host'], page: ['None', 'Not set'] })
          expect(await unmatched.text('route-note')).toContain('no page does, which is a 404 on every host')
        }
        finally {
          await unmatched.page.close()
        }
      })

      it('explains the apex and a reserved subdomain', async () => {
        const apex = await openTab('/', 'localhost')
        try {
          expect((await apex.snapshot()).state).toEqual({
            tenant: null,
            tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' },
          })
          expect(await apex.text('state-label')).toBe('Apex')
          expect(await apex.text('state-text')).toBe('localhost is a root domain. It is the apex, which has no tenant.')
          expect(await apex.row('resolution', 'tenant')).toBe('None')
          expect(await apex.row('resolution', 'source')).toBe('None')
          expect(await apex.text('public-data')).toContain('This page has no tenant.')

          await apex.page.click('#to-pricing')
          await expect.poll(apex.scope).toEqual({ path: '/pricing', verdict: 'In scope', rule: ['apex', 'Includes this host'], page: ['apex', 'Includes this host'] })
        }
        finally {
          await apex.page.close()
        }

        const reserved = await openTab('/', 'admin.localhost')
        try {
          expect(await reserved.text('state-label')).toBe('Reserved subdomain')
          expect(await reserved.text('state-text')).toContain('admin.localhost is in reservedSubdomains')
          expect(await reserved.row('resolution', 'state')).toBe('reserved')
          expect(await reserved.row('resolution', 'subdomain')).toBe('admin')

          await reserved.page.click('#to-pricing')
          await expect.poll(reserved.scope).toEqual({ path: '/pricing', verdict: 'Out of scope', rule: ['apex', 'Excludes this host'], page: ['apex', 'Excludes this host'] })
          expect(await reserved.text('route-text')).toContain('This host is a reserved subdomain')
        }
        finally {
          await reserved.page.close()
        }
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
        expect(await tab.locator('li.tenant[data-tenant="acme"] .way').count()).toBe(2)
        expect(await tab.locator('body').textContent()).not.toContain('secret-plan')
        await page.close()
      })

      it('explains a change of owner without resolving the host or changing the open page', async () => {
        const host = 'shop.localhost'
        // Use another host so the change itself records no observation of the shop.
        async function assignShop(owner: 'first' | 'second') {
          const res = await fetchWithHost('/api/reassign?owner=' + owner, 'acme.localhost', { method: 'POST' })
          expect(res.status).toBe(200)
        }

        await assignShop('first')
        const { page, tab } = await openTenants('/', host)
        async function refresh() {
          const [response] = await Promise.all([
            page.waitForResponse(urlWithHost('/__tenancy/tenants', host)),
            tab.locator('[data-testid="tenants-refresh"]').click(),
          ])
          expect(response.status()).toBe(200)
          await tab.locator('[data-testid="tenants-refresh"]:enabled').waitFor()
          expect(await tab.locator('[data-testid="tenants-problem"]').count()).toBe(0)
        }

        try {
          const notice = tab.locator('[data-testid="tenant-mismatch"]')
          expect(await way(tab, 'first', host).getAttribute('aria-current')).toBe('page')
          expect(await notice.count()).toBe(0)

          await assignShop('second')
          const lookups = (await getLookups())[host]
          await refresh()
          expect((await getLookups())[host]).toBe(lookups)
          expect(await notice.count()).toBe(0)

          const owner = await fetchWithHost('/api/owner', host)
          expect(JSON.parse(owner.body).tenantId).toBe('second')
          await refresh()
          await way(tab, 'second', host).waitFor()
          expect(await notice.allTextContents()).toEqual([expect.stringMatching(/first.*shop\.localhost.*second/s)])
          expect(await way(tab, 'first', host).count()).toBe(0)
          expect(await way(tab, 'second', host).getAttribute('aria-current')).toBeNull()
          expect(await shownTenant(page)).toBe('first:')
        }
        finally {
          await Promise.all([page.close(), assignShop('first')])
        }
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
        const { page, tab } = await openTenants('/?token=query-secret#fragment-secret', 'globex.localhost')
        expect(await way(tab, 'acme', 'acme.test').getAttribute('href')).not.toContain('secret')
        await way(tab, 'acme', 'acme.test').click()
        await page.waitForURL(url => url.hostname === 'globex.localhost' && url.pathname === '/')
        expect(await shownTenant(page)).toBe('acme:Acme')
        expect((await page.context().cookies()).find(cookie => cookie.name === 'nuxt-tenancy-override')).toMatchObject({ domain: 'globex.localhost', value: 'host%3Dacme.test' })

        const again = await openTabOn(page)
        await again.locator('[data-testid="view-tenants"]').click()
        await again.locator('[data-testid="view-inspector"]').click()
        const inspector = again.locator('[data-testid="inspector"]')
        expect(await inspector.locator('[data-row="overridden"] dd').textContent()).toBe('globex.localhost')
        expect(await inspector.locator('[data-row="isPrimary"] dd').textContent()).toBe('No')
        expect(await inspector.locator('[data-row="host"] dd').textContent()).toBe('acme.test')
        expect(await inspector.textContent()).not.toMatch(/secret-plan|Globex|#2563eb/)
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

      it('clears a failed simulation from the standalone tab without a page snapshot', async () => {
        const page = await createPage()
        try {
          const host = 'globex.localhost'
          await page.goto(urlWithHost('/__tenancy/override?host=missing.test', host))
          expect(await page.textContent('body')).toBe('Not Found')
          await page.goto(urlWithHost('/__tenancy/devtools/', host))
          await page.locator('[data-testid="view-tenants"]').click()
          expect(await page.locator('[data-testid="override"]').textContent()).toContain('missing.test')
          await page.locator('[data-testid="override-clear"]').click()
          await page.waitForURL(urlWithHost('/', host))
          expect(await shownTenant(page)).toBe('globex:Globex')
        }
        finally {
          await page.close()
        }
      })

      it('keeps the first segment on the apex even when it names another tenant', async () => {
        const { page, tab } = await openTenants('/globex/settings', 'acme.localhost')
        try {
          expect(await tab.locator('[data-testid="tenants-path"]').textContent()).toContain('/globex/settings')
          const apex = tab.locator('[data-source=apex] .way').getByText('localhost', { exact: true })
          const target = urlWithHost('/globex/settings', 'localhost')
          await apex.click({ timeout: 5000 })
          await page.waitForURL(target, { waitUntil: 'commit', timeout: 5000 })
          expect(await shownTenant(page)).toBe('none')
        }
        finally {
          await page.close()
        }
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

      it('asks the dev server only once opened, shows live unknown-host 404s, setup/cache stats and filters without tenant data', async () => {
        await fetchWithHost('/', 'hooli.localhost', html)
        const { page, tab, requests } = await openTab('/', 'acme.localhost')
        try {
          // The inspector is the view the tab opens with, and asks nothing.
          expect(await tab.locator('[data-testid="view-inspector"]').getAttribute('aria-current')).toBe('page')
          expect(requests).not.toContain('/__tenancy/requests')

          await tab.locator('[data-testid="view-requests"]').click()
          await tab.locator('[data-testid="requests-status"]').waitFor()
          expect(requests).toContain('/__tenancy/requests')
          expect(await tab.locator('[data-testid="inspector"]').count()).toBe(0)

          // The page itself, setup and lookup cache stats, without leaking tenant data.
          const own = tab.locator(line('acme.localhost/')).first()
          expect(await own.locator('[data-part="state"]').textContent()).toBe('Tenant')
          expect((await own.locator('[data-part="tenant"]').textContent())?.trim()).toBe('acme (static)')

          const text = async (selector: string) => (await tab.locator(selector).textContent())?.replace(/\s+/g, ' ').trim()
          expect(await text('[data-testid="setup"] [data-row="rootDomains"] dd')).toBe('localhost')
          expect(await text('[data-testid="setup"] [data-row="unknownHost"] dd')).toBe('Answered with a 404')
          expect(await text('[data-testid="cache-text"]')).toMatch(/^\d+ of \d+ lookups reused an answer or joined a pending call\.$/)
          expect(await text('[data-testid="cache"] [data-row="found"] dd')).toMatch(/^\d+ hosts?$/)

          // A live 404 on an unknown host appears while the tab is open on acme.localhost.
          expect(await tab.locator(line('pied-piper.localhost/launch')).count()).toBe(0)
          expect((await fetchWithHost('/launch?ref=query-secret', 'pied-piper.localhost', html)).status).toBe(404)
          const request = tab.locator(line('pied-piper.localhost/launch'))
          await request.waitFor({ timeout: 10_000 })
          expect(await request.getAttribute('data-outcome')).toBe('unknown-host')
          expect(await request.locator('[data-part="state"]').textContent()).toBe('Unknown host')
          expect(await request.locator('[data-part="outcome"]').textContent()).toBe('404 Unknown host')
          expect(await request.locator('[data-part="lookup"]').textContent()).toMatch(/^lookup, .+ ms$/)

          await request.locator('summary').click()
          expect((await request.locator('[data-resolver="directory"]').textContent())?.replace(/\s+/g, ' ')).toContain('No tenant')
          expect((await request.locator('[data-resolver="lookup"]').textContent())?.replace(/\s+/g, ' ')).toContain('Called the resolver')

          const body = await tab.locator('body').textContent()
          expect(body).not.toContain('query-secret')
          expect(body).not.toContain('secret-plan')
          expect(body).not.toContain('Hooli')

          await tab.locator('[data-testid="requests-filter"]').fill('acme.localhost')
          const shown = await tab.locator('details.request').evaluateAll(items => items.map(item => item.getAttribute('data-request') ?? ''))
          expect(shown.length).toBeGreaterThan(0)
          expect(shown.every(req => req.startsWith('acme.localhost/'))).toBe(true)
        }
        finally {
          await page.close()
        }
      })

      it('opens on its own on a host whose pages are all a 404, and remembers the view', async () => {
        // DevTools never loads on an unknown host, but the tab's own URL does.
        const page = await createPage()
        try {
          await page.goto(urlWithHost('/__tenancy/devtools/', 'initech.localhost'))
          await page.locator('[data-testid="problem"]').waitFor()
          await page.locator('[data-testid="view-requests"]').click()
          await page.locator('[data-testid="requests-status"]').waitFor()
          expect(await page.locator('[data-testid="problem"]').count()).toBe(0)

          await page.reload()
          await page.locator('[data-testid="requests-status"]').waitFor()
          expect(await page.locator('[data-testid="view-requests"]').getAttribute('aria-current')).toBe('page')
        }
        finally {
          await page.close()
        }
      })
    })
  })
})
