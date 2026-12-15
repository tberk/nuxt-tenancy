import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('tenants in the path from the lookup resolver', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/path-lookup', import.meta.url)),
  })

  it('asks the resolver about the first path segment', async () => {
    const body = JSON.parse((await fetchWithHost('/acme/api/tenant', 'localhost')).body)
    expect(body).toEqual({ tenant: 'tenant-1', prefix: '/acme', path: '/api/tenant' })
  })

  it('serves the tenant under the segment, whatever its id', async () => {
    const res = await fetchWithHost('/globex', 'localhost')
    expect(res.body).toMatch(/<p id="tenant">\s*tenant-2\s*<\/p>/)
    expect(res.body).toMatch(/<p id="name">\s*Globex\s*<\/p>/)
    expect(res.body).toMatch(/href="\/globex\/about"/)
    expect(res.body).toMatch(/baseURL:"\/globex\/"/)
  })

  it('keeps the apex for a segment the resolver does not know', async () => {
    expect(JSON.parse((await fetchWithHost('/api/tenant', 'localhost')).body).tenant).toBeNull()
    expect((await fetchWithHost('/nope/api/tenant', 'localhost')).status).toBe(404)
    // The id of a tenant is not its path.
    expect((await fetchWithHost('/tenant-1/api/tenant', 'localhost')).status).toBe(404)
  })

  it('does not ask about paths outside the root domains', async () => {
    expect((await fetchWithHost('/acme/api/tenant', 'evil.test')).status).toBe(404)
    const calls: string[] = JSON.parse((await fetchWithHost('/api/calls', 'localhost')).body)
    expect(calls).toContain('evil.test')
    expect(calls).not.toContain('evil.test/acme')
  })

  it('caches the answer per host and segment', async () => {
    await fetchWithHost('/acme/api/tenant', 'localhost')
    await fetchWithHost('/acme/api/tenant', 'localhost')
    const calls: string[] = JSON.parse((await fetchWithHost('/api/calls', 'localhost')).body)
    expect(calls.filter(call => call === 'localhost/acme')).toHaveLength(1)
  })

  it('does not ask about segments that cannot name a tenant', async () => {
    await fetchWithHost('/_nuxt/missing.js', 'localhost')
    await fetchWithHost('/favicon.ico', 'localhost')
    const calls: string[] = JSON.parse((await fetchWithHost('/api/calls', 'localhost')).body)
    expect(calls.filter(call => call.includes('_nuxt') || call.includes('favicon'))).toEqual([])
  })
})
