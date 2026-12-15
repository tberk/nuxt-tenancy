import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'

function text(res: HostResponse, id: string): string | undefined {
  return res.body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]
}

const html = { accept: 'text/html' }
const rootDir = fileURLToPath(new URL('./fixtures/scope', import.meta.url))

/** The URL of a path on the root domain, which the test server's own address is not. */
function rootURL(path: string): string {
  const target = new URL(url(path))
  target.hostname = 'localhost'
  return target.href
}

describe('the tenancy route rule with tenants in the path', async () => {
  await setup({
    rootDir,
    browser: true,
    nuxtConfig: {
      tenancy: { resolvers: ['path'] },
    },
  })

  it('matches the rule by the path without the tenant\'s prefix', async () => {
    const res = await fetchWithHost('/acme/api/tenant', 'localhost')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ route: 'tenant', tenant: 'acme', state: 'tenant' })
  })

  it('serves a tenant route to tenants only', async () => {
    expect((await fetchWithHost('/api/tenant', 'localhost')).status).toBe(404)
    expect((await fetchWithHost('/api/tenant', 'www.localhost')).status).toBe(404)
  })

  it('serves an apex route to the apex only', async () => {
    expect(JSON.parse((await fetchWithHost('/api/apex', 'localhost')).body)).toEqual({ route: 'apex', tenant: null, state: 'apex' })
    expect((await fetchWithHost('/acme/api/apex', 'localhost')).status).toBe(404)
  })

  it('serves a route with no rule, and one opened with "any", to both', async () => {
    for (const path of ['/api/both', '/api/tenant/open']) {
      expect(JSON.parse((await fetchWithHost(path, 'localhost')).body)).toMatchObject({ state: 'apex' })
      expect(JSON.parse((await fetchWithHost(`/acme${path}`, 'localhost')).body)).toMatchObject({ tenant: 'acme' })
    }
  })

  it('scopes pages', async () => {
    const dashboard = await fetchWithHost('/acme/dashboard', 'localhost', { headers: html })
    expect(dashboard.status).toBe(200)
    expect(text(dashboard, 'tenant')).toBe('acme')
    expect((await fetchWithHost('/dashboard', 'localhost', { headers: html })).status).toBe(404)

    expect((await fetchWithHost('/pricing', 'localhost', { headers: html })).status).toBe(200)
    const pricing = await fetchWithHost('/acme/pricing', 'localhost', { headers: html })
    expect(pricing.status).toBe(404)
    expect(text(pricing, 'error')).toBe('404')
    expect(text(pricing, 'tenant')).toBe('acme')
  })

  it('gives the payload of a page the scope of the page', async () => {
    expect((await fetchWithHost('/acme/reports', 'localhost', { headers: html })).status).toBe(200)
    expect((await fetchWithHost('/acme/reports/_payload.json', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/reports/_payload.json', 'localhost')).status).toBe(404)
  })

  it('scopes pages by their page meta', async () => {
    const tenant = await fetchWithHost('/acme/meta-tenant', 'localhost', { headers: html })
    expect(tenant.status).toBe(200)
    expect(text(tenant, 'tenant')).toBe('acme')
    expect((await fetchWithHost('/meta-tenant', 'localhost', { headers: html })).status).toBe(404)

    expect((await fetchWithHost('/meta-apex', 'localhost', { headers: html })).status).toBe(200)
    const apex = await fetchWithHost('/acme/meta-apex', 'localhost', { headers: html })
    expect(apex.status).toBe(404)
    expect(text(apex, 'error')).toBe('404')
    expect(text(apex, 'tenant')).toBe('acme')

    expect((await fetchWithHost('/acme/account/billing', 'localhost', { headers: html })).status).toBe(200)
    expect((await fetchWithHost('/account/billing', 'localhost', { headers: html })).status).toBe(404)
    expect((await fetchWithHost('/account/login', 'localhost', { headers: html })).status).toBe(200)
  })

  it('checks the page meta on navigation below a prefix', async () => {
    const page = await createPage()
    await page.goto(rootURL('/acme/links'), { waitUntil: 'hydration' })
    await page.click('#to-meta-tenant')
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'meta-tenant')
    expect(new URL(page.url()).pathname).toBe('/acme/meta-tenant')
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
    await page.click('#to-meta-apex')
    await page.waitForSelector('#error')
    expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
    expect(new URL(page.url()).pathname).toBe('/acme/meta-apex')
    await page.close()
  })

  it('checks the page meta on navigation on the apex', async () => {
    const page = await createPage()
    await page.goto(rootURL('/links'), { waitUntil: 'hydration' })
    await page.click('#to-meta-tenant')
    await page.waitForSelector('#error')
    expect(new URL(page.url()).pathname).toBe('/meta-tenant')
    await page.close()
  })

  it('checks the rule of a page on navigation below a prefix', async () => {
    const page = await createPage()
    await page.goto(rootURL('/acme/links'), { waitUntil: 'hydration' })
    await page.click('#to-dashboard')
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'dashboard')
    expect(new URL(page.url()).pathname).toBe('/acme/dashboard')
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
    await page.click('#to-pricing')
    await page.waitForSelector('#error')
    expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
    expect(new URL(page.url()).pathname).toBe('/acme/pricing')
    // The same 404 as on a server render, and as for a page that does not exist.
    const message = (await page.textContent('#message'))?.trim()
    expect(message).toBe('Page not found: /pricing')
    expect(text(await fetchWithHost('/acme/pricing', 'localhost', { headers: html }), 'message')).toBe(message)
    expect(text(await fetchWithHost('/acme/missing', 'localhost', { headers: html }), 'message')).toBe('Page not found: /missing')
    await page.close()
  })

  it('checks the rule of a page on navigation on the apex', async () => {
    const page = await createPage()
    await page.goto(rootURL('/links'), { waitUntil: 'hydration' })
    await page.click('#to-dashboard')
    await page.waitForSelector('#error')
    expect(new URL(page.url()).pathname).toBe('/dashboard')
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
    await page.click('#to-pricing')
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'pricing')
    await page.close()
  })

  it('checks a prerendered page once the tenant has arrived', async () => {
    const page = await createPage()
    await page.goto(rootURL('/acme/dashboard/static'), { waitUntil: 'hydration' })
    await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'tenant')
    expect((await page.textContent('#tenant'))?.trim()).toBe('acme')
    expect(await page.$('#error')).toBeNull()
    await page.goto(rootURL('/dashboard/static'), { waitUntil: 'hydration' })
    await page.waitForSelector('#error')
    expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /dashboard/static')
    expect(new URL(page.url()).pathname).toBe('/dashboard/static')
    await page.close()
  })

  it('answers the tenancy endpoint below a prefix', async () => {
    expect((await fetchWithHost('/acme/__tenancy', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/__tenancy', 'localhost')).status).toBe(200)
  })

  it('checks routes called with tenantFetch', async () => {
    expect(JSON.parse((await fetchWithHost('/acme/api/fetch?path=/api/tenant', 'localhost')).body)).toEqual({ status: 200, body: { route: 'tenant', tenant: 'acme', state: 'tenant' } })
    expect(JSON.parse((await fetchWithHost('/acme/api/fetch?path=/api/apex', 'localhost')).body)).toEqual({ status: 404, body: null })
    expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/tenant', 'localhost')).body)).toEqual({ status: 404, body: null })
    expect(JSON.parse((await fetchWithHost('/api/fetch?path=/api/apex', 'localhost')).body)).toMatchObject({ status: 200 })
  })
})
