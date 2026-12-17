import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('host lookup with other resolvers', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/path-lookup', import.meta.url)),
    nuxtConfig: { tenancy: { tenants: ['fallback'], resolvers: ['path', 'lookup', 'header'] } },
  })

  it('ends a lookup miss without trying a later tenant selector', async () => {
    const headers = { 'x-tenant-id': 'fallback' }
    const apex = await fetchWithHost('/api/tenant', 'localhost', { headers })
    expect(JSON.parse(apex.body).tenant).toBe('fallback')
    expect((await fetchWithHost('/api/tenant', 'missing.test', { headers })).status).toBe(404)
  })

  it('keeps paths out of lookup, even when the path resolver runs first', async () => {
    const calls = async () => JSON.parse((await fetchWithHost('/api/calls', 'localhost')).body) as string[]
    const before = await calls()
    for (const id of ['acme', 'globex'])
      expect((await fetchWithHost(`/${id}/api/tenant`, 'localhost')).status).toBe(404)
    const result = await fetchWithHost('/api/tenant', 'acme.io')
    expect(JSON.parse(result.body)).toMatchObject({ tenant: 'tenant-1', prefix: null })
    expect(await calls()).toEqual([...before, 'acme.io'])
  })
})
