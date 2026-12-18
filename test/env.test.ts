import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { getNitroVersion } from '@nuxt/kit'
import { setup, startServer, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('deployment host index and runtime overrides', async () => {
  // Nitro v3 needs an array default to decode the tenants override. The
  // cached routes must also vary by the trusted scheme at build time.
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    nuxtConfig: { tenancy: { trustForwardedProto: true } },
  })

  it('fails every request when trustForwardedHost is turned on after a build that does not vary by it', async () => {
    await startServer({ env: { NUXT_TENANCY_TRUST_FORWARDED_HOST: 'true' } })
    for (const path of ['/cached', '/api/tenant']) {
      const res = await fetchWithHost(path, 'app.internal:3000', { headers: { 'x-forwarded-host': 'acme.localhost' } })
      expect(res.status).toBe(500)
    }
  })

  it('recompiles ordered addresses under the effective roots', async () => {
    const tenants = [
      { id: 'Org_1', addresses: [{ domain: 'Shop.TEST.' }, { subdomain: 'old' }], private: { secret: 'private-plan' } },
      { id: 'org_1', addresses: [{ domain: 'eu.example.com' }, { subdomain: 'new' }] },
    ]
    await startServer({ env: {
      NUXT_TENANCY_ROOT_DOMAINS: JSON.stringify(['example.com', 'eu.example.com']),
      NUXT_TENANCY_TENANTS: JSON.stringify(tenants),
    } })
    for (const [host, id, primary] of [
      ['old.eu.example.com:3000', 'Org_1', 'shop.test'],
      ['shop.test', 'Org_1', 'shop.test'],
      ['eu.example.com', 'org_1', 'eu.example.com'],
      ['new.example.com', 'org_1', 'eu.example.com'],
    ] as const) {
      const response = await fetchWithHost('/api/tenant', host)
      expect(response.status, host).toBe(200)
      const { tenant } = JSON.parse(response.body)
      expect(tenant).toMatchObject({ id, primary: { domain: primary } })
      expect(tenant).not.toHaveProperty('addresses')
    }
    const bootstrap = await fetchWithHost('/__tenancy', 'old.eu.example.com')
    expect(JSON.parse(bootstrap.body).tenant).toEqual({ id: 'Org_1', public: {} })
    expect(bootstrap.body).not.toMatch(/private-plan|shop.test|addresses/)
    expect((await fetchWithHost('/api/tenant', 'acme.localhost')).status).toBe(404)
    expect(JSON.parse((await fetchWithHost('/api/tenant', 'www.eu.example.com')).body).tenancy.state).toBe('apex')
  })

  it.each(['NUXT_TENANCY_RESOLVERS', 'NITRO_TENANCY_REDIRECT_TO_PRIMARY_HOST'])('rejects removed deployment setting %s', async (key) => {
    await startServer({ env: { [key]: 'false' } })
    for (const host of ['acme.localhost', 'globex.localhost'])
      expect((await fetchWithHost('/api/tenant', host)).status).toBe(500)
  })

  it('fails closed on a collision after a root change', async () => {
    await startServer({ env: { NUXT_TENANCY_ROOT_DOMAINS: '["localhost","acme.localhost"]' } })
    for (const host of ['acme.localhost', 'globex.localhost'])
      expect((await fetchWithHost('/api/tenant', host)).status).toBe(500)
  })

  it('continues unknown hosts when unknownHost is set to continue', async () => {
    await startServer({ env: {
      NUXT_TENANCY_UNKNOWN_HOST: 'continue',
      NUXT_TENANCY_ROOT_DOMAINS: JSON.stringify(['localhost', 'app.localhost']),
    } })

    const evil = await fetchWithHost('/api/tenant', 'evil.com')
    expect(evil.status).toBe(200)
    expect(JSON.parse(evil.body)).toEqual({
      tenant: null,
      tenancy: { state: 'unknown', tenantId: null, host: 'evil.com', reason: 'no-match' },
    })
    expect((await fetchWithHost('/', 'evil.com')).body).toContain('<div>basic</div>')
    expect((await fetchWithHost('/api/tenant-only', 'evil.com')).status).toBe(404)

    for (const [subdomain, rootDomain] of [['missing', 'localhost'], ['other', 'app.localhost']] as const) {
      const host = `${subdomain}.${rootDomain}`
      expect(JSON.parse((await fetchWithHost('/api/tenant', host)).body)).toEqual({
        tenant: null,
        tenancy: { state: 'unknown', tenantId: null, host, reason: 'no-match', rootDomain, subdomain },
      })
      const urls = await fetchWithHost('/api/urls', host + ':3000')
      expect(JSON.parse(urls.body)[1]).toBe(`http://globex.${rootDomain}:3000/`)
      const page = await fetchWithHost('/', host)
      expect(page.status).toBe(200)
      expect(page.body).toContain(`<p id="place">${rootDomain}|${subdomain}</p>`)
      expect((await fetchWithHost('/api/tenant-only', host)).status).toBe(404)
    }

    // Malformed authorities still fail closed, while known tenants still resolve.
    expect((await fetchWithHost('/api/tenant', 'acme..localhost')).status).toBe(404)
    expect(JSON.parse((await fetchWithHost('/api/tenant', 'acme.localhost')).body)).toMatchObject({ tenant: { id: 'acme' } })
  })

  it('uses the sole root for jobs and keeps unregistered records out of a closed installation', async () => {
    await startServer()
    const res = await fetchWithHost('/api/urls?job=1', 'localhost:3000')
    expect(JSON.parse(res.body)).toEqual(['https://acme.localhost/', 'https://globex.localhost/', null])
  })

  it('uses the first address, request root and trusted scheme for configured tenants', async () => {
    await startServer({ env: {
      NUXT_TENANCY_ROOT_DOMAINS: JSON.stringify(['localhost', 'example.com']),
      NUXT_TENANCY_RESERVED_SUBDOMAINS: JSON.stringify(['admin']),
      NUXT_TENANCY_TENANTS: JSON.stringify([
        { id: 'acme' },
        { id: 'globex' },
        { id: 'primary', addresses: [{ domain: 'acme.test' }, { domain: 'also.test' }] },
        { id: 'solo', addresses: [{ domain: 'solo.test' }] },
        { id: 'alias', addresses: [{ domain: 'one.test' }, { domain: 'two.test' }] },
        { id: 'wrong', site: { url: 'https://acme.test' } },
      ]),
    } })

    async function urls(host: string, root = '', headers = {}) {
      const response = await fetchWithHost('/api/urls' + root, host, { headers })
      expect(response.status).toBe(200)
      return JSON.parse(response.body)
    }

    expect(await urls('localhost:3000')).toEqual(['https://acme.test/', 'http://globex.localhost:3000/', 'https://one.test/', 'http://wrong.localhost:3000/', null, null, 'https://solo.test/'])
    expect(await urls('acme.test')).toEqual(['http://acme.test/', null, 'https://one.test/', null, null, null, 'https://solo.test/'])

    const headers = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'acme.localhost:3000' }
    expect((await urls('acme.example.com:8443', '', headers))[1]).toBe('https://globex.example.com:8443/')
    expect((await urls('localhost:3000', '?root=localhost'))[0]).toBe('https://acme.test/')
    expect((await urls('localhost:3000', '?root=example.com'))[1]).toBe('https://globex.example.com/')
    expect(await urls('localhost', '?root=other.test')).toEqual(Array(7).fill(null))
  })
})

for (const tenants of [['acme', 'initech'], []]) {
  describe(`deployment with ${tenants.length} configured tenants`, async () => {
    await setup({
      rootDir: fileURLToPath(new URL('./fixtures/lookup-order', import.meta.url)),
      nuxtConfig: { tenancy: { tenants } },
    })

    async function checkList(ids: string[]) {
      for (const id of ['acme', 'globex']) {
        const response = await fetchWithHost('/__tenancy', `${id}.localhost`)
        expect(response.status).toBe(ids.includes(id) ? 200 : 404)
        if (ids.includes(id))
          expect(JSON.parse(response.body).tenancy.tenantId).toBe(id)
      }
    }

    async function calls(): Promise<string[]> {
      return JSON.parse((await fetchWithHost('/api/calls', 'localhost')).body)
    }

    it('never hands registered hosts to lookup with a configured list', async () => {
      for (const host of ['acme.localhost', 'initech.localhost', 'other.localhost'])
        expect((await fetchWithHost('/__tenancy', host)).status).toBe(tenants.includes(host.split('.')[0]!) ? 200 : 404)
      const hosts = await calls()
      expect(hosts).toContain('other.localhost')
      for (const id of ['acme', 'initech'])
        expect(hosts.includes(`${id}.localhost`)).toBe(!tenants.includes(id))
    })

    if (tenants.length > 0) {
      it('ends a lookup miss without trying a forged header or sending apex paths to lookup', async () => {
        const headers = { 'x-tenant-id': 'acme' }
        expect(JSON.parse((await fetchWithHost('/api/tenant', 'localhost', { headers })).body).tenant).toBeNull()
        expect((await fetchWithHost('/api/tenant', 'missing.test', { headers })).status).toBe(404)

        const before = await calls()
        for (const id of ['acme', 'globex'])
          expect((await fetchWithHost(`/${id}/api/tenant`, 'localhost')).status).toBe(404)
        const result = await fetchWithHost('/api/tenant', 'acme.io')
        expect(JSON.parse(result.body)).toMatchObject({ tenant: 'tenant-1', path: '/api/tenant' })
        expect(await calls()).toEqual([...before, 'acme.io'])
      })
    }
    else {
      it('keeps uncached lookups independent when a host changes owners mid-request', async () => {
        const host = 'shop.localhost'
        const control = (action: 'move' | 'release') => fetchWithHost(`/api/shop?action=${action}`, 'localhost', { method: 'POST' })
        const lookups = async () => (await calls()).filter(value => value === host).length
        const read = async () => {
          const response = await fetchWithHost('/api/tenant', host)
          expect(response.status).toBe(200)
          return JSON.parse(response.body).tenant
        }

        let finished = false
        const first = read().finally(() => {
          finished = true
        })
        // Avoid hanging if the new owner's request joins the pending lookup.
        const timeout = setTimeout(() => control('release'), 5000)
        try {
          await expect.poll(lookups).toBe(1)
          await control('move')
          expect(await read()).toBe('globex')
          expect(await read()).toBe('globex')
          expect(await lookups()).toBe(3)
          expect(finished).toBe(false)
        }
        finally {
          clearTimeout(timeout)
          await control('release')
        }
        expect(await first).toBe('acme')
        expect(await read()).toBe('globex')
      })
    }

    it('keeps host selection closed across deployment overrides', async () => {
      await checkList(tenants)
      await startServer({ env: { NUXT_TENANCY_TENANTS: '' } })
      if (getNitroVersion(useTestContext().nuxt!) === 2) {
        for (const id of ['acme', 'globex'])
          expect((await fetchWithHost('/__tenancy', `${id}.localhost`)).status).toBe(500)
      }
      else {
        // Nitro v3 discards the empty string for an array default.
        await checkList(tenants)
      }
      await startServer({ env: { NUXT_TENANCY_TENANTS: '[]' } })
      await checkList([])
      await startServer({ env: { NUXT_TENANCY_TENANTS: '[{"id":"globex"}]' } })
      await checkList(['globex'])
    })
  })
}

describe('roots without a tenant list and getTenantUrl', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/hosts', import.meta.url)),
    nuxtConfig: {
      serverHandlers: [
        { route: '/api/links', handler: fileURLToPath(new URL('./fixtures/tenant-urls.ts', import.meta.url)) },
      ],
    },
  })

  it('only serves tenant labels after explicit wildcard opt-in and builds wildcard URLs', async () => {
    const hosts = ['acme.localhost', 'globex.eu.localhost']
    for (const host of hosts)
      expect((await fetchWithHost('/__tenancy', host)).status).toBe(404)

    await startServer({ env: {
      NUXT_TENANCY_WILDCARD_SUBDOMAINS: 'true',
      NUXT_TENANCY_TRUST_FORWARDED_PROTO: 'true',
      NUXT_TENANCY_ROOT_DOMAINS: JSON.stringify(['localhost', 'eu.localhost', 'example.com']),
    } })
    for (const host of hosts) {
      const response = await fetchWithHost('/__tenancy', host)
      const id = host.split('.')[0]
      expect(JSON.parse(response.body)).toMatchObject({
        tenant: { id, public: {} },
        tenancy: { state: 'tenant', tenantId: id, source: 'wildcard', address: { subdomain: id }, isPrimary: true },
      })
    }
    for (const host of ['eu.localhost', 'admin.eu.localhost', 'www.localhost'])
      expect(JSON.parse((await fetchWithHost('/__tenancy', host)).body).tenant).toBeNull()
    expect((await fetchWithHost('/__tenancy', 'a.b.localhost')).status).toBe(404)

    async function links(root: string, headers = {}) {
      const response = await fetchWithHost(`/api/links?root=${root}`, 'localhost:3000', { headers })
      expect(response.status).toBe(200)
      return JSON.parse(response.body)
    }
    expect(await links('localhost')).toEqual(['http://acme.localhost:3000/', 'http://globex.localhost:3000/'])
    expect(await links('localhost', { 'x-forwarded-proto': 'https' })).toEqual(['https://acme.localhost:3000/', 'https://globex.localhost:3000/'])
    expect(await links('example.com')).toEqual(['https://acme.example.com/', 'https://globex.example.com/'])
  })
})
