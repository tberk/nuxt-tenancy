import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

for (const fixture of ['hosts', 'context']) {
  const wildcard = fixture === 'hosts'
  describe(`getTenantUrl with ${wildcard ? 'wildcard' : 'lookup'} tenants`, async () => {
    await setup({
      rootDir: fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url)),
      nuxtConfig: {
        tenancy: {
          trustForwardedProto: true,
          ...(wildcard && { wildcardSubdomains: true, rootDomains: ['example.com'] }),
        },
        serverHandlers: [{ route: '/api/links', handler: fileURLToPath(new URL('./fixtures/tenant-urls.ts', import.meta.url)) }],
      },
    })

    it('reuses the trusted scheme and port only within the request root', async () => {
      async function urls(root: string, headers = {}) {
        const response = await fetchWithHost(`/api/links?root=${root}`, 'localhost:3000', { headers })
        expect(response.status).toBe(200)
        return JSON.parse(response.body)
      }
      expect(await urls('localhost')).toEqual(['http://acme.localhost:3000', 'http://globex.localhost:3000'])
      expect(await urls('localhost', { 'x-forwarded-proto': 'https' })).toEqual(['https://acme.localhost:3000', 'https://globex.localhost:3000'])
      expect(await urls('example.com')).toEqual(['https://acme.example.com', 'https://globex.example.com'])
    })
  })
}

describe('getTenantUrl', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    nuxtConfig: {
      tenancy: {
        rootDomains: ['example.com'],
        reservedSubdomains: ['admin'],
        trustForwardedProto: true,
        tenants: [
          { id: 'primary', addresses: [{ domain: 'acme.test' }, { domain: 'also.test' }] },
          { id: 'solo', addresses: [{ domain: 'solo.test' }] },
          { id: 'alias', addresses: [{ domain: 'one.test' }, { domain: 'two.test' }] },
          { id: 'wrong', site: { url: 'https://acme.test' } },
        ],
      },
    },
  })

  async function urls(host: string, root = '', headers = {}) {
    const response = await fetchWithHost('/api/urls' + root, host, { headers })
    expect(response.status).toBe(200)
    return JSON.parse(response.body)
  }

  it('uses the first address even with several aliases and independent SEO metadata', async () => {
    expect(await urls('localhost:3000')).toEqual(['https://acme.test', 'http://globex.localhost:3000', 'https://one.test', 'http://wrong.localhost:3000', null, null, 'https://solo.test'])
    expect(await urls('acme.test')).toEqual(['http://acme.test', null, 'https://one.test', null, null, null, 'https://solo.test'])
  })

  it('uses the request root and trusted scheme or a specific configured root', async () => {
    const headers = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'acme.localhost:3000' }
    expect((await urls('acme.example.com:8443', '', headers))[1]).toBe('https://globex.example.com:8443')
    expect((await urls('localhost:3000', '?root=localhost'))[0]).toBe('https://acme.test')
    expect((await urls('localhost:3000', '?root=example.com'))[1]).toBe('https://globex.example.com')
    expect(await urls('localhost', '?root=other.test')).toEqual(Array(7).fill(null))
  })
})
