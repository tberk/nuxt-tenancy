import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

async function request(path: string, host: string) {
  const res = await fetchWithHost(`/app/api/${path}`, host)
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}

function control(action = 'counts') {
  return request(`skip/control?action=${action}`, 'localhost')
}

describe('host snapshots in the installed middleware', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/lifecycle', import.meta.url)) })

  beforeEach(async () => {
    await control('reset')
  })

  it.each([
    ['alias.test', 'Fixed', { state: 'tenant', source: 'static', address: { domain: 'alias.test' }, isPrimary: null }, 0],
    ['fixed.example.com', 'Fixed', { state: 'tenant', source: 'static', address: { subdomain: 'fixed' }, isPrimary: true }, 0],
    ['shop.test', 'acme', { state: 'tenant', source: 'lookup', address: { domain: 'shop.test' }, isPrimary: null }, 1],
    ['shop.localhost', 'acme', { state: 'tenant', source: 'lookup', address: { domain: 'shop.localhost' }, isPrimary: false }, 1],
    ['globex.example.com', 'globex', { state: 'tenant', source: 'lookup', address: { domain: 'globex.example.com' }, isPrimary: true }, 1],
    ['www.localhost', null, { state: 'apex', subdomain: 'www' }, 0],
    ['admin.localhost', null, { state: 'reserved', subdomain: 'admin' }, 0],
    ['missing.test', null, { state: 'unknown', reason: 'no-match' }, 1],
  ] as const)('shares one immutable answer with hooks and readers on %s', async (host, id, fields, lookups) => {
    const result = await request('snapshot', host)
    expect(result).toMatchObject({ id, stable: true, frozen: true, tenancy: { host, tenantId: id, ...fields } })
    expect(result.tenancy).not.toHaveProperty('reserved')
    expect(result.tenancy).not.toHaveProperty('resolver')
    expect(await control()).toMatchObject({ lookups, hooks: 1 })
  })

  it('refuses to pin a continued unknown host', async () => {
    expect(await request('pin', 'missing.test')).toEqual({ rejected: expect.stringContaining('requires an admitted') })
    expect(await control()).toMatchObject({ hooks: 1, lookups: 1 })
  })

  it('keeps both context properties absent on excluded requests', async () => {
    for (const host of ['acme.localhost', 'globex.localhost', 'missing.test'])
      expect(await request('skip/child', host)).toEqual({ tenant: null, tenancy: null, bound: false })
    expect(await control()).toMatchObject({ hooks: 0, lookups: 0 })
  })

  it('lets the next owner finish on the same host while the first lookup waits', async () => {
    await control('hold')
    const first = request('snapshot', 'shop.localhost')
    try {
      await expect.poll(async () => (await control()).waiting).toBe(true)
      await control('move')
      expect(await request('snapshot', 'shop.localhost')).toMatchObject({ id: 'globex', stable: true, frozen: true })
    }
    finally {
      await control('release')
    }
    expect(await first).toMatchObject({ id: 'acme', stable: true, frozen: true })
    expect(await control()).toMatchObject({ hooks: 2, lookups: 2 })
  })

  it('resolves ordinary SSR children separately, clears skipped children and preserves both parents', async () => {
    await Promise.all(['acme', 'globex'].map(async (id) => {
      const res = await fetchWithHost('/app/', `${id}.localhost`)
      expect(res.status).toBe(200)
      const other = id === 'acme' ? 'globex' : 'acme'
      expect(res.body).toContain(`<p>${id}|${id}|${other}|||false|||false|true</p>`)
    }))
    expect(await control()).toMatchObject({ hooks: 6, lookups: 6 })
  })
})
