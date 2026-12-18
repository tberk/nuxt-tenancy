import { beforeEach, describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { control, fixture } from './prototype'

async function request(route: string, host: string) {
  const res = await fetchWithHost(`/app/api/${route}`, host)
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}

describe('prototype fixture', async () => {
  await setup({ rootDir: fixture })

  // This resets fixture state. Only the cache test uses the cached URL.
  beforeEach(async () => {
    await control('reset')
  })

  it('calls the unknown hook once without dispatching Nuxt’s error page', async () => {
    const res = await fetchWithHost('/app/', 'unknown.localhost', { headers: { accept: 'text/html' } })
    expect(res.status).toBe(404)
    expect(await control()).toEqual({
      lookups: 1, resolved: 0, unknown: 1, middleware: 0, handlers: 0, renders: 0, pending: false,
    })
  })

  it('runs the same handler once on the cached route and twice on the uncached route', async () => {
    expect(await request('cached', 'acme.localhost')).toEqual({ tenant: 'acme', run: 1 })
    expect(await request('cached', 'acme.localhost')).toEqual({ tenant: 'acme', run: 1 })
    expect((await control()).handlers).toBe(1)

    expect(await request('live', 'acme.localhost')).toEqual({ tenant: 'acme', run: 2 })
    expect(await request('live', 'acme.localhost')).toEqual({ tenant: 'acme', run: 3 })
    expect(await control()).toEqual({
      lookups: 4, resolved: 4, unknown: 0, middleware: 4, handlers: 3, renders: 0, pending: false,
    })
  })

  it('moves only the shop host from Acme to Globex', async () => {
    expect((await request('live', 'shop.localhost')).tenant).toBe('acme')
    await control('move')
    expect((await request('live', 'shop.localhost')).tenant).toBe('globex')
    expect((await request('live', 'acme.localhost')).tenant).toBe('acme')
    expect((await request('live', 'globex.localhost')).tenant).toBe('globex')
    expect((await control()).lookups).toBe(4)
  })

  it('holds one handler until released', async () => {
    await control('hold')
    const first = request('live', 'acme.localhost')
    try {
      await expect.poll(async () => (await control()).pending).toBe(true)
      expect(await request('live', 'globex.localhost')).toEqual({ tenant: 'globex', run: 2 })
    }
    finally {
      await control('release')
    }
    expect(await first).toEqual({ tenant: 'acme', run: 1 })
  })

  it('counts server renders separately from API handlers', async () => {
    const res = await fetchWithHost('/app/', 'globex.localhost')
    expect(res.status).toBe(200)
    expect(res.body).toMatch(/<p id="tenant">\s*globex\s*<\/p>/)
    expect(await control()).toMatchObject({ renders: 1, handlers: 0 })
  })
})
