import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe.each([false, true])('site URL fallback with trustForwardedHost: %s', async (trustForwardedHost) => {
  const nuxtConfig = {
    site: { url: '' },
    routeRules: { '/prerendered': { prerender: false } },
    tenancy: { trustForwardedHost },
  }
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/site-config', import.meta.url)),
    nuxtConfig,
  })

  it('uses the resolved host for the fallback URL on the server and in cached pages', async () => {
    function request(path: string, host: string, repeat = false) {
      if (trustForwardedHost)
        return fetchWithHost(path, 'app.internal', { headers: { 'x-forwarded-host': `proxy.example.com, ${host}` } })
      return fetchWithHost(path, host, { headers: repeat ? {} : { 'x-forwarded-host': 'proxy.example.com' } })
    }

    const hosts = [
      ['localhost', 'http://localhost'],
      ['www.localhost', 'http://www.localhost'],
      ['admin.localhost:3000', 'http://admin.localhost:3000'],
      ['acme.localhost', 'https://acme.io'],
      ['globex.localhost', 'http://globex.localhost'],
    ] as const
    for (const [host, url] of hosts) {
      const site = await request('/api/site', host)
      expect(JSON.parse(site.body).url).toBe(url)
      const page = await request('/cached', host)
      expect(page.body).toContain(`<p id="url">${url}</p>`)
    }
    for (const [host, url] of hosts) {
      const page = await request('/cached', host, true)
      expect(page.body).toContain(`<p id="url">${url}</p>`)
    }
  })
})
