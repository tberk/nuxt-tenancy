import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { $fetch, createPage, setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'

const SECRET = 'acme-server-only-secret'

/** The tenant state that the page payload carries, from the inline `__NUXT_DATA__`. */
function hasTenantState(html: string): boolean {
  const payload = html.match(/<script[^>]+id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? ''
  return payload.includes('$snuxt-tenancy')
}

function paragraph(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

function varies(res: HostResponse): string[] {
  return String(res.headers.vary ?? '').split(',').map(name => name.trim().toLowerCase())
}

async function getJson(path: string, host: string) {
  const res = await fetchWithHost(path, host)
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}

describe('basic fixture', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    browser: true,
  })

  describe('server context', () => {
    it('builds the expected Nuxt and Nitro versions for Node', async () => {
      await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
    })

    it.each([
      ['acme.localhost', 'acme'],
      ['globex.localhost:3000', 'globex'],
      ['ACME.localhost.', 'acme'],
    ])('resolves %j to tenant %j', async (host, id) => {
      const res = await fetchWithHost('/api/tenant', host)
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toMatchObject({
        tenant: { id },
        tenancy: { state: 'tenant', tenantId: id, source: 'static' },
      })
    })

    it('resolves the tenant before the app\'s own server middleware runs', async () => {
      const res = await fetchWithHost('/api/middleware-tenant', 'acme.localhost')
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ tenantId: 'acme' })
    })

    it('has no tenant on the apex', async () => {
      const res = await fetchWithHost('/api/tenant', 'localhost:3000')
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({
        tenant: null,
        tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' },
      })
    })

    it.each([
      ['an unrelated host', 'evil.com'],
      ['a subdomain that is not a known tenant', 'initech.localhost'],
      ['a nested subdomain', 'eu.acme.localhost'],
      ['a malformed host', 'acme..localhost'],
      ['a port out of range', 'acme.localhost:99999'],
      ['a list of hosts', 'acme.localhost, evil.com'],
      ['an IP address', '127.0.0.1'],
    ])('responds 404 to %s', async (_, host) => {
      const res = await fetchWithHost('/api/tenant', host)
      expect(res.status).toBe(404)
    })

    it('denies an unknown host without rendering Nuxt', async () => {
      const res = await fetchWithHost('/', 'evil.com', { headers: { accept: 'text/html' } })
      expect(res.status).toBe(404)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.body).toBe('Not Found')
    })

    it('skips resolution on ignored paths, whatever the host', async () => {
      for (const host of ['evil.com', '10.0.0.5:3000', 'acme.localhost:3000']) {
        const res = await fetchWithHost('/healthz', host)
        expect(res.status).toBe(200)
        expect(JSON.parse(res.body)).toEqual({ ok: true, tenancy: null, link: 'https://globex.localhost/' })
      }
    })

    describe('spoofed headers', () => {
      it('ignores X-Forwarded-Host unless trustForwardedHost is on', async () => {
        const res = await fetchWithHost('/api/tenant', 'acme.localhost', { headers: { 'x-forwarded-host': 'globex.localhost' } })
        expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'acme' } })

        const unknown = await fetchWithHost('/api/tenant', 'evil.com', { headers: { 'x-forwarded-host': 'globex.localhost' } })
        expect(unknown.status).toBe(404)
      })

      it('ignores a tenant ID header on the apex', async () => {
        const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { 'x-tenant-id': 'acme' } })
        expect(JSON.parse(res.body)).toMatchObject({ tenant: null, tenancy: { state: 'apex' } })
      })
    })

    describe('getTenants', () => {
      const listed = [
        { id: 'acme', primary: { subdomain: 'acme' }, public: { name: 'Acme Corp', color: '#e11d48' }, private: { secret: SECRET } },
        { id: 'globex', primary: { subdomain: 'globex' }, public: {}, private: {} },
      ]

      it('lists the tenants of the option, in order, to every host alike', async () => {
        for (const host of ['localhost', 'acme.localhost', 'globex.localhost']) {
          const res = await fetchWithHost('/api/tenants', host)
          expect(JSON.parse(res.body).tenants).toEqual(listed)
        }
      })

      it('uses configured records for job IDs and fills omitted data on loaded records', async () => {
        const { jobs, loaded } = JSON.parse((await fetchWithHost('/api/tenants', 'globex.localhost')).body)
        expect(jobs).toEqual(listed.map(tenant => tenant.private))
        expect(loaded).toEqual({ id: 'other', public: {}, private: { secret: 'loaded' } })
      })

      it('cannot be changed by a request', async () => {
        expect(JSON.parse((await fetchWithHost('/api/tenants', 'acme.localhost')).body).frozen).toBe(true)
        expect(JSON.parse((await fetchWithHost('/api/tenant', 'acme.localhost')).body).tenant.id).toBe('acme')
        expect(JSON.parse((await fetchWithHost('/api/tenants', 'globex.localhost')).body).tenants).toEqual(listed)
      })
    })

    describe('getTenantLookupCacheStats', () => {
      it('is null without a lookup resolver', async () => {
        const res = await fetchWithHost('/api/cache-stats', 'acme.localhost')
        expect(res.status).toBe(200)
        expect(JSON.parse(res.body)).toEqual({ stats: null })
      })
    })

    describe('requireTenant', () => {
      it('returns the tenant and responds 404 on the apex', async () => {
        const res = await fetchWithHost('/api/tenant-only', 'globex.localhost')
        expect(res.status).toBe(200)
        expect(JSON.parse(res.body)).toEqual({ id: 'globex' })

        const apex = await fetchWithHost('/api/tenant-only', 'localhost')
        expect(apex.status).toBe(404)
      })
    })
  })

  describe('app context', () => {
    describe('useTenant', () => {
      it('renders and hydrates the public part of the tenant without server-only fields', async () => {
        const res = await fetchWithHost('/', 'acme.localhost')
        expect(res.status).toBe(200)
        expect(res.body).toMatch(/<p id="tenant">\s*acme:Acme Corp\s*<\/p>/)
        expect(res.body).toMatch(/<p id="state">\s*tenant\s*<\/p>/)
        expect(hasTenantState(res.body)).toBe(true)
        expect(res.body).not.toContain(SECRET)
        expect(res.body).not.toContain('"secret"')

        // The server still keeps the private fields.
        const api = await fetchWithHost('/api/tenant', 'acme.localhost')
        expect(JSON.parse(api.body)).toMatchObject({ tenant: { id: 'acme', public: { name: 'Acme Corp' }, private: { secret: SECRET } } })
      })

      it('renders a tenant without data and is null on the apex', async () => {
        const globex = await fetchWithHost('/', 'globex.localhost')
        expect(globex.body).toMatch(/<p id="tenant">\s*globex:\s*<\/p>/)

        const apex = await fetchWithHost('/', 'localhost')
        expect(apex.body).toMatch(/<p id="tenant">\s*none\s*<\/p>/)
        expect(apex.body).toMatch(/<p id="state">\s*apex\s*<\/p>/)
      })
    })

    describe('useRequiredTenant', () => {
      it('renders a tenant-only page for a tenant and 404 on the apex', async () => {
        const res = await fetchWithHost('/tenant-only', 'globex.localhost', { headers: { accept: 'text/html' } })
        expect(res.status).toBe(200)
        expect(res.body).toMatch(/<p id="tenant">\s*globex\s*<\/p>/)

        const apex = await fetchWithHost('/tenant-only', 'localhost', { headers: { accept: 'text/html' } })
        expect(apex.status).toBe(404)
        expect(apex.body).toMatch(/<title>404\b/)
      })
    })

    describe('tenant endpoint', () => {
      it('returns the public tenant, apex state and 404 for unknown hosts', async () => {
        const res = await fetchWithHost('/__tenancy', 'acme.localhost:3000')
        expect(res.status).toBe(200)
        expect(res.headers['cache-control']).toBe('no-store')
        expect(JSON.parse(res.body)).toEqual({
          tenant: { id: 'acme', public: { name: 'Acme Corp', color: '#e11d48' } },
          tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' },
        })
        expect(res.body).not.toContain(SECRET)

        const apex = await fetchWithHost('/__tenancy', 'localhost')
        expect(JSON.parse(apex.body)).toMatchObject({ tenant: null, tenancy: { state: 'apex' } })

        const unknown = await fetchWithHost('/__tenancy', 'evil.com')
        expect(unknown.status).toBe(404)
      })
    })

    describe('without server rendering', () => {
      it('sends no tenant with the SPA shell and still validates the host', async () => {
        const res = await fetchWithHost('/spa', 'acme.localhost')
        expect(res.status).toBe(200)
        expect(hasTenantState(res.body)).toBe(false)
        expect(res.body).not.toContain('Acme Corp')

        expect((await fetchWithHost('/spa', 'evil.com')).status).toBe(404)
      })
    })

    describe('prerendering', () => {
      it('renders prerendered pages with no tenant', async () => {
        const page = await $fetch<string>('/prerendered')
        expect(page).toMatch(/<p id="tenant">\s*none\s*<\/p>/)
        expect(page).toMatch(/<p id="state">\s*unresolved\s*<\/p>/)
      })
    })

    describe('theming recipe', () => {
      it('marks the document with the tenant and leaves it unmarked without one', async () => {
        const tenant = await fetchWithHost('/themed', 'acme.localhost')
        expect(tenant.body).toMatch(/<html[^>]* data-tenant="acme"/)
        expect(tenant.body).toMatch(/<html[^>]* style="--brand:#e11d48"/)

        const apex = await fetchWithHost('/themed', 'localhost')
        expect(apex.body).not.toMatch(/<html[^>]* data-tenant=/)
        expect(apex.body).not.toContain('--brand')
        expect(apex.body).not.toMatch(/<html[^>]* style=/)
      })
    })
  })

  describe('cache safety', () => {
    describe('a page cached with swr', () => {
      it('serves each tenant and the apex its own cached page with Vary: host', async () => {
        const acme = await fetchWithHost('/cached', 'acme.localhost')
        const globex = await fetchWithHost('/cached', 'globex.localhost')
        const acmeAgain = await fetchWithHost('/cached', 'acme.localhost')
        const apex = await fetchWithHost('/cached', 'localhost')

        expect(paragraph(acme, 'tenant')).toBe('acme')
        expect(paragraph(globex, 'tenant')).toBe('globex')
        expect(paragraph(globex, 'render')).not.toBe(paragraph(acme, 'render'))
        expect(paragraph(acmeAgain, 'render')).toBe(paragraph(acme, 'render'))
        expect(paragraph(apex, 'tenant')).toBe('none')
        expect(varies(acme)).toContain('host')
      })

      it('serves each tenant its own payload', async () => {
        const acme = await fetchWithHost('/cached/_payload.json', 'acme.localhost')
        const globex = await fetchWithHost('/cached/_payload.json', 'globex.localhost')
        expect(acme.status).toBe(200)
        expect(globex.status).toBe(200)
        expect(acme.body).toContain('tenant:acme')
        expect(acme.body).not.toContain('tenant:globex')
        expect(globex.body).toContain('tenant:globex')
        expect(globex.body).not.toContain('tenant:acme')
        expect(varies(globex)).toContain('host')
      })
    })

    describe('an API route cached with cache', () => {
      it('serves each tenant its own cached response with Vary: host', async () => {
        const acme = JSON.parse((await fetchWithHost('/api/cached', 'acme.localhost')).body)
        const globexRes = await fetchWithHost('/api/cached', 'globex.localhost')
        const globex = JSON.parse(globexRes.body)
        const acmeAgain = JSON.parse((await fetchWithHost('/api/cached', 'acme.localhost')).body)
        expect(acme.tenant).toBe('acme')
        expect(globex.tenant).toBe('globex')
        expect(acmeAgain).toEqual(acme)
        expect(varies(globexRes)).toContain('host')
      })
    })

    describe('error responses', () => {
      it('never serves a tenant page to the apex or caches 404 responses', async () => {
        const tenant = await fetchWithHost('/cached-tenant-only', 'acme.localhost', { headers: { accept: 'text/html' } })
        expect(tenant.status).toBe(200)
        expect(paragraph(tenant, 'tenant')).toBe('acme')

        const apex = await fetchWithHost('/cached-tenant-only', 'localhost', { headers: { accept: 'text/html' } })
        expect(apex.status).toBe(404)

        const other = await fetchWithHost('/cached-tenant-only', 'globex.localhost', { headers: { accept: 'text/html' } })
        expect(other.status).toBe(200)
        expect(paragraph(other, 'tenant')).toBe('globex')

        const unknown = await fetchWithHost('/cached', 'evil.com', { headers: { accept: 'text/html' } })
        expect(unknown.status).toBe(404)
        const unknownAgain = await fetchWithHost('/cached', 'evil.com', { headers: { accept: 'text/html' } })
        expect(unknownAgain.status).toBe(404)
        expect(unknownAgain.headers['cache-control'] ?? '').not.toMatch(/max-?age/)
      })
    })
  })

  describe('internal calls', () => {
    describe('tenantFetch', () => {
      it('calls a route as the same tenant, keeps apex and port, and ignores untrusted headers', async () => {
        expect(await getJson('/api/internal/tenant-fetch', 'acme.localhost')).toEqual({
          status: 200,
          body: { tenant: 'acme', state: 'tenant', host: 'acme.localhost' },
        })
        expect(await getJson('/api/internal/tenant-fetch', 'globex.localhost')).toMatchObject({
          body: { tenant: 'globex' },
        })
        expect(await getJson('/api/internal/tenant-fetch', 'localhost')).toMatchObject({
          body: { tenant: null, state: 'apex' },
        })
        expect(await getJson('/api/internal/tenant-fetch', 'acme.localhost:3000')).toMatchObject({
          body: { tenant: 'acme', host: 'acme.localhost:3000' },
        })
        expect(await getJson('/api/internal/tenant-fetch?host=globex.localhost', 'acme.localhost')).toMatchObject({
          body: { tenant: 'acme' },
        })

        const proto = await fetchWithHost('/api/internal/tenant-fetch', 'acme.localhost', { headers: { 'x-forwarded-proto': 'https' } })
        expect(proto.status).toBe(200)
        expect(JSON.parse(proto.body).body).not.toHaveProperty('proto')
      })

      it('forwards credentials by default and drops them with forwardHeaders: false', async () => {
        const credentials = { cookie: 'session=acme-visitor', authorization: 'Bearer acme-token' }
        const res = await fetchWithHost('/api/internal/credentials', 'acme.localhost', { headers: credentials })
        expect(JSON.parse(res.body)).toEqual({ tenant: 'acme', ...credentials })

        for (const tenant of ['acme', 'globex']) {
          const stripped = await fetchWithHost('/api/internal/credentials?forward=false', `${tenant}.localhost`, { headers: credentials })
          expect(JSON.parse(stripped.body)).toEqual({ tenant, cookie: null, authorization: null })
        }
      })

      it('refuses an absolute URL', async () => {
        const { error } = await getJson('/api/internal/external', 'acme.localhost')
        expect(error).toMatch(/only calls routes of this app/)
      })
    })

    describe('during server rendering', () => {
      it('gives API routes the tenant of the page and none on the apex', async () => {
        for (const tenant of ['acme', 'globex']) {
          const res = await fetchWithHost('/internal', `${tenant}.localhost`)
          expect(res.status).toBe(200)
          expect(res.body).toMatch(new RegExp(`<p id="direct">\\s*${tenant}\\s*</p>`))
          expect(res.body).toMatch(new RegExp(`<p id="request">\\s*${tenant}\\s*</p>`))
          expect(res.body).toMatch(new RegExp(`<p id="nested">\\s*${tenant}\\s*</p>`))
        }

        const apex = await fetchWithHost('/internal', 'localhost')
        expect(apex.body).toMatch(/<p id="direct">\s*none\s*<\/p>/)
        expect(apex.body).toMatch(/<p id="request">\s*none\s*<\/p>/)
        expect(apex.body).toMatch(/<p id="nested">\s*none\s*<\/p>/)
      })
    })
  })

  describe('app context in the browser', () => {
    /** Open a page on a host. Chromium resolves `*.localhost` to the loopback address. */
    async function openPage(path: string, host: string) {
      const page = await createPage()
      const messages: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning')
          messages.push(message.text())
      })
      page.on('pageerror', error => messages.push(error.message))
      await page.goto(urlWithHost(path, host), { waitUntil: 'hydration' })
      return { page, messages }
    }

    it('hydrates tenant and apex pages without a mismatch', async () => {
      const acme = await openPage('/', 'acme.localhost')
      expect(await acme.page.textContent('#tenant')).toContain('acme:Acme Corp')
      expect(acme.messages.filter(text => /hydration/i.test(text))).toEqual([])
      await acme.page.close()

      const apex = await openPage('/', 'localhost')
      expect(await apex.page.textContent('#tenant')).toContain('none')
      expect(apex.messages.filter(text => /hydration/i.test(text))).toEqual([])
      await apex.page.close()
    })

    it('resolves the tenant in the browser without server rendering', async () => {
      const { page, messages } = await openPage('/spa', 'acme.localhost')
      await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'tenant')
      expect(await page.textContent('#tenant')).toContain('acme:Acme Corp')
      expect(messages).toEqual([])
      await page.close()
    })

    it('enforces useRequiredTenant without server rendering', async () => {
      const acme = await openPage('/spa-required', 'acme.localhost')
      await acme.page.waitForSelector('#tenant')
      expect(await acme.page.textContent('#tenant')).toContain('acme:Acme Corp')
      expect(acme.messages).toEqual([])
      await acme.page.close()

      const apex = await openPage('/spa-required', 'localhost')
      await apex.page.waitForFunction(() => document.title.startsWith('404') || document.body.textContent?.includes('404'))
      expect(await apex.page.$('#tenant')).toBeNull()
      await apex.page.close()
    })

    it.each(['/prerendered', '/prerendered/?q=1#section'])('resolves the tenant after hydration on %s', async (path) => {
      const { page, messages } = await openPage(path, 'globex.localhost')
      await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'tenant')
      expect(await page.textContent('#tenant')).toContain('globex:')
      expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
      await page.close()
    })

    it('applies the tenant theme without a mismatch on SSR and prerendered pages', async () => {
      const ssr = await openPage('/themed', 'acme.localhost')
      expect(await ssr.page.getAttribute('html', 'data-tenant')).toBe('acme')
      expect(await ssr.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim())).toBe('#e11d48')
      expect(ssr.messages.filter(text => /hydration/i.test(text))).toEqual([])
      await ssr.page.close()

      const pre = await openPage('/themed-prerendered', 'acme.localhost')
      await pre.page.waitForFunction(() => document.documentElement.dataset.tenant === 'acme')
      expect(await pre.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim())).toBe('#e11d48')
      expect(pre.messages.filter(text => /hydration/i.test(text))).toEqual([])
      await pre.page.close()

      const apex = await openPage('/themed-prerendered', 'localhost')
      await apex.page.waitForFunction(() => document.querySelector('#brand')?.textContent?.trim() === 'none')
      expect(await apex.page.getAttribute('html', 'data-tenant')).toBeNull()
      expect(await apex.page.getAttribute('html', 'style')).toBeNull()
      await apex.page.close()
    })
  })
})
