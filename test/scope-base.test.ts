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

describe('the tenancy route rule below a base URL', async () => {
  await setup({
    rootDir,
    browser: true,
    nuxtConfig: {
      app: { baseURL: '/app/' },
    },
  })

  it('matches rules by the path below the base URL', async () => {
    expect(JSON.parse((await fetchWithHost('/app/api/tenant', 'acme.localhost')).body)).toMatchObject({ route: 'tenant', tenant: 'acme' })
    expect((await fetchWithHost('/app/api/tenant', 'localhost')).status).toBe(404)
    expect((await fetchWithHost('/app/api/apex', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/app/api/apex', 'acme.localhost')).status).toBe(404)
    expect((await fetchWithHost('/app/api/both', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/app/api/tenant/open', 'localhost')).status).toBe(200)
  })

  it('matches ignored paths below the base URL', async () => {
    for (const host of ['acme.localhost', 'globex.localhost', 'unknown.localhost']) {
      const res = await fetchWithHost('/app/healthz', host)
      expect(res.status).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ route: 'healthz', tenant: null, state: null })
    }
  })

  it('scopes pages and their payloads', async () => {
    const res = await fetchWithHost('/app/dashboard', 'acme.localhost', { headers: html })
    expect(res.status).toBe(200)
    expect(text(res, 'tenant')).toBe('acme')
    const apex = await fetchWithHost('/app/dashboard', 'localhost', { headers: html })
    expect(apex.status).toBe(404)
    expect(apex.body).toBe('Not Found')
    expect(apex.headers['cache-control']).toBe('no-store')
    expect((await fetchWithHost('/app/reports/_payload.json', 'acme.localhost')).status).toBe(200)
    expect((await fetchWithHost('/app/reports/_payload.json', 'localhost')).status).toBe(404)
  })

  it('words the 404 with the path below the base URL', async () => {
    expect(text(await fetchWithHost('/app/meta-tenant', 'localhost', { headers: html }), 'message')).toBe('Page not found: /meta-tenant')
    expect(text(await fetchWithHost('/app/missing', 'localhost', { headers: html }), 'message')).toBe('Page not found: /missing')
  })

  it('checks the rule of a page on navigation in the browser', async () => {
    const page = await createPage()
    const target = new URL(url('/app/links'))
    target.hostname = 'localhost'
    await page.goto(target.href, { waitUntil: 'hydration' })
    await page.click('#to-pricing')
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'pricing')
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('#page')?.textContent?.trim() === 'links')
    await page.click('#to-dashboard')
    await page.waitForSelector('#error')
    expect((await page.textContent('#message'))?.trim()).toBe('Page not found: /dashboard')
    expect(new URL(page.url()).pathname).toBe('/app/dashboard')
    await page.close()
  })

  it('answers the tenancy endpoint on every host', async () => {
    expect((await fetchWithHost('/app/__tenancy', 'localhost')).status).toBe(200)
    expect((await fetchWithHost('/app/__tenancy', 'acme.localhost')).status).toBe(200)
  })
})
