import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('getTenantUrl', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    nuxtConfig: {
      tenancy: {
        rootDomains: ['localhost', 'example.com'],
        reservedSubdomains: ['admin'],
        trustForwardedProto: true,
        tenants: [
          { id: 'primary', site: { url: 'https://acme.test' } },
          'solo', 'alias',
          { id: 'wrong', site: { url: 'https://acme.test' } },
        ],
        customDomains: { 'acme.test': 'primary', 'also.test': 'primary', 'solo.test': 'solo', 'one.test': 'alias', 'two.test': 'alias' },
      },
    },
  })

  async function urls(host: string, root = '', headers = {}) {
    const response = await fetchWithHost('/api/urls' + root, host, { headers })
    expect(response.status).toBe(200)
    return JSON.parse(response.body)
  }

  it('uses the verified primary and declines ambiguous or mismatched hosts', async () => {
    expect(await urls('localhost:3000')).toEqual(['https://acme.test', 'http://globex.localhost:3000', null, null, null, null, 'http://solo.test'])
    expect(await urls('acme.test')).toEqual(['https://acme.test', null, null, null, null, null, 'http://solo.test'])
  })

  it('uses the request root and trusted scheme or a specific configured root', async () => {
    expect((await urls('acme.example.com', '', { 'x-forwarded-proto': 'https' }))[1]).toBe('https://globex.example.com')
    expect((await urls('localhost:3000', '?root=localhost'))[0]).toBe('http://primary.localhost:3000')
    expect((await urls('localhost:3000', '?root=example.com'))[1]).toBe('http://globex.example.com')
    expect(await urls('localhost', '?root=other.test')).toEqual(Array(7).fill(null))
  })
})
