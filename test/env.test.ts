import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { getNitroVersion } from '@nuxt/kit'
import { setup, startServer, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

// Built without trustForwardedHost, so cached routes vary by Host alone, then
// run with it turned on by an environment variable.
describe('runtime options that cached routes do not vary by', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    env: { NUXT_TENANCY_TRUST_FORWARDED_HOST: 'true' },
  })

  it('fails every request instead of sharing cached pages between tenants', async () => {
    for (const path of ['/cached', '/api/tenant']) {
      const res = await fetchWithHost(path, 'app.internal:3000', { headers: { 'x-forwarded-host': 'acme.localhost' } })
      expect(res.status).toBe(500)
    }
  })
})

describe('deployment host index', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)) })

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

  it.each(['NUXT_TENANCY_RESOLVERS', 'NUXT_TENANCY_TENANT_HEADER', 'NITRO_TENANCY_REDIRECT_TO_PRIMARY_HOST'])('rejects removed deployment setting %s', async (key) => {
    await startServer({ env: { [key]: 'false' } })
    for (const host of ['acme.localhost', 'globex.localhost'])
      expect((await fetchWithHost('/api/tenant', host)).status).toBe(500)
  })

  it('fails closed on a collision after a root change', async () => {
    await startServer({ env: { NUXT_TENANCY_ROOT_DOMAINS: '["localhost","acme.localhost"]' } })
    for (const host of ['acme.localhost', 'globex.localhost'])
      expect((await fetchWithHost('/api/tenant', host)).status).toBe(500)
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

    it('never hands registered hosts to lookup with a configured list', async () => {
      for (const host of ['acme.localhost', 'initech.localhost', 'other.localhost'])
        expect((await fetchWithHost('/__tenancy', host)).status).toBe(tenants.includes(host.split('.')[0]!) ? 200 : 404)
      const calls: string[] = JSON.parse((await fetchWithHost('/api/calls', 'localhost')).body)
      expect(calls).toContain('other.localhost')
      for (const id of ['acme', 'initech'])
        expect(calls.includes(`${id}.localhost`)).toBe(!tenants.includes(id))
    })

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

describe('roots without a tenant list', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/hosts', import.meta.url)) })

  it('only serves tenant labels after explicit wildcard opt-in', async () => {
    const hosts = ['acme.localhost', 'globex.eu.localhost']
    for (const host of hosts)
      expect((await fetchWithHost('/__tenancy', host)).status).toBe(404)

    await startServer({ env: { NUXT_TENANCY_WILDCARD_SUBDOMAINS: 'true' } })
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
  })
})
