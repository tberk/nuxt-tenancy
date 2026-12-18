import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getNitroVersion } from '@nuxt/kit'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { control, fixture } from './prototype'
import { acme, billing, browser, cancelledNavigation, checkPages, copyFixture, exclusions, globex, invalidBootstrap, payloads, shellMove, shells, spa } from './rendering'

async function rescan(rootDir: string, ssr: boolean) {
  const source = await readFile(join(rootDir, 'pages/account/billing.vue'), 'utf8')
  await writeFile(join(rootDir, 'pages/account/added.vue'), source.replaceAll('billing', 'added'))
  if (ssr)
    await expect.poll(async () => (await fetchWithHost('/app/account/added', globex)).body, { timeout: 20_000 }).toContain('added|GLOBEX')
  await writeFile(join(rootDir, 'server/middleware/rescan.ts'), `
    import { defineEventHandler } from 'nuxt/server'
    export default defineEventHandler(event => { event.res.headers.set('x-rescan', 'yes') })
  `)
  await expect.poll(async () => (await fetchWithHost('/app/', acme)).headers['x-rescan'], { timeout: 20_000 }).toBe('yes')
  // The new route takes over from the SPA renderer without a restart.
  await writeFile(join(rootDir, 'server/api/rescan.get.ts'), `
    export default defineEventHandler(event => getSiteConfig(event).name)
  `)
  for (const host of [acme, globex])
    await expect.poll(async () => (await fetchWithHost('/app/api/rescan', host)).body, { timeout: 20_000 }).toBe(host.split('.')[0] + '-site')
}

for (const ssr of [true, false]) {
  describe(`rendering in development (ssr ${ssr})`, async () => {
    const rootDir = copyFixture()
    await setup({ rootDir, dev: true, browser: true, nuxtConfig: { ssr } })

    it('enforces both scopes before setup through a development rescan', async () => {
      await useTestContext().nuxt!.close()
      const instance = await control('instance')
      expect(instance.id).toBeTruthy()
      if (process.env.EXPECTED_NITRO_VERSION)
        expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))

      await exclusions(ssr)
      await shells(ssr ? 'spa' : 'billing')
      await shellMove()
      await rescan(rootDir, ssr)
      if (ssr) {
        await payloads()
        await checkPages(true)
      }
      await shells(ssr ? 'spa' : 'added')
      await shellMove()
      await invalidBootstrap(ssr ? spa : billing, 'development')
      expect(await control('instance')).toEqual(instance)
    }, 180_000)
  })
}

for (const ssr of [false, true]) {
  describe(`without pages (ssr ${ssr})`, async () => {
    await setup({ rootDir: join(fixture, '../no-pages'), browser: true, nuxtConfig: { ssr } })

    it('keeps Site Config in server middleware and handlers but out of shells', async () => {
      for (const host of [acme, globex]) {
        const id = host.split('.')[0]!
        const site = 'https://' + id + '.test'
        for (const [path, value] of [
          ['/api/site/one', id + '-site'],
          ['/robots.txt', 'Sitemap: ' + site + '/app/sitemap.xml'],
          ['/sitemap.xml', '<loc>' + site + '/app/hello</loc>'],
        ] as const) {
          const result = await fetchWithHost('/app' + path, host, { headers: { accept: 'text/html' } })
          expect(result.status, path).toBe(200)
          expect(result.headers['x-site'], path).toBe(id + '-site')
          expect(result.body, path).toContain(value)
        }
        const post = await fetchWithHost('/app/api/submit', host, { method: 'POST' })
        expect(post.body).toBe(id + '-site')
        for (const path of ['/spa', '/api/missing', '/api/submit']) {
          const shell = await fetchWithHost('/app' + path, host)
          expect(shell.headers['x-site'], path).toBe('Directory')
          expect(shell.body).not.toMatch(/acme-site|globex-site/)
        }
        // A literal POST overlaps a dynamic GET. h3 v1 remembers the
        // renderer fallback from PUT on the literal route, even for GET.
        const path = '/app/api/site/new'
        const put = await fetchWithHost(path, host, { method: 'PUT' })
        expect(put.headers['x-site']).toBe('Directory')
        const get = await fetchWithHost(path, host)
        if (getNitroVersion(useTestContext().nuxt!) === 2) {
          expect(get.body).toContain('<!DOCTYPE html>')
          expect(get.body).not.toMatch(/acme-site|globex-site/)
        }
        else {
          expect(get.body).toBe(id + '-site')
        }
      }
    })

    it('restores both readers after unsuccessful navigation', cancelledNavigation)

    it('rejects a gateway hostname that differs from the browser hostname', async () => {
      for (const host of [acme, globex]) {
        const { page, go, setups, requests } = await browser(host)
        try {
          await page.setExtraHTTPHeaders({ 'x-forwarded-host': host === acme ? globex : acme })
          await go('/')
          expect(await page.textContent('#error')).toBe('503')
          expect(await setups()).toEqual([])
          expect(requests).toHaveLength(ssr ? 0 : 1)
        }
        finally {
          await page.close()
        }
      }
    })

    it('stops app.vue before setup on failed bootstrap or missing SSR state', async () => {
      for (const host of [acme, globex]) {
        const { page, go, setups, requests } = await browser(host)
        try {
          if (ssr) {
            await page.route('**/app/', async (route) => {
              const response = await route.fetch()
              const body = (await response.text()).replace('$snuxt-tenancy', '$somitted')
              await route.fulfill({ response, body })
            }, { times: 1 })
          }
          else {
            await page.route('**/__tenancy', route => route.fulfill({ status: 503 }), { times: 1 })
          }
          await go('/')
          expect(await page.textContent('#error')).toBe('503')
          await page.click('#error')
          expect(await page.textContent('#error')).toBe('503')
          expect(await setups()).toEqual([])
          await go('/')
          expect(await page.textContent('#app')).toBe(host.split('.')[0])
          expect(await setups()).toEqual(['app'])
          expect(requests).toHaveLength(ssr ? 0 : 2)
        }
        finally {
          await page.close()
        }
      }
    })
  })
}
