import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createPage, setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'

/**
 * `nuxt dev` with DevTools turned off: the module adds no tab, no snapshot,
 * no recording of requests and no warning. DevTools v3 and an app without DevTools are covered by the
 * unit tests of the check.
 */
describe('the DevTools tab with DevTools turned off', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/devtools', import.meta.url)),
    dev: true,
    browser: true,
    env: { TEST: '', VITEST: '', NODE_ENV: 'development' },
    nuxtConfig: { devtools: { enabled: false } },
  })

  it('serves no tab', async () => {
    const res = await fetchWithHost('/__tenancy/devtools/', 'acme.localhost')
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('<title>Tenancy</title>')
  })

  it('has no endpoint of the Requests view, and records nothing', async () => {
    const res = await fetchWithHost('/__tenancy/requests', 'acme.localhost')
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('"requests"')
    expect(JSON.parse((await fetchWithHost('/_recorded', 'acme.localhost')).body)).toEqual({ recorded: false })
  })

  it('publishes no snapshot', async () => {
    const page = await createPage()
    await page.goto(urlWithHost('/', 'acme.localhost'), { waitUntil: 'hydration' })
    // Vite can reload the page after dependency optimisation. Check both
    // values in the same hydrated document, even across a reload.
    await page.waitForFunction(() => {
      const app = document.querySelector('#__nuxt') as { __vue_app__?: unknown } | null
      return app?.__vue_app__ && document.querySelector('#tenant')?.textContent?.includes('acme:Acme')
        && !('__NUXT_TENANCY_DEVTOOLS__' in window)
    })
    await page.close()
  })

  it('logs no warning', () => {
    const logs = useTestContext().serverLogs ?? []
    // The dev server's own output is there, so a warning would be too.
    expect(logs.length).toBeGreaterThan(0)
    expect(logs.map(String).filter(line => line.includes('[nuxt-tenancy]'))).toEqual([])
  })
})
