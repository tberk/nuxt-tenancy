import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { $fetch, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'

interface Echo {
  method: string
  host: string
  custom: string | null
  body: string | null
  tenant: string | null
}

describe('test helpers', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  })

  describe('fetchWithHost', () => {
    it('requests the server under each tenant\'s host', async () => {
      const acme = await fetchWithHost('/api/echo', 'acme.localhost')
      const globex = await fetchWithHost('/api/echo', 'globex.localhost')
      expect(acme.status).toBe(200)
      expect(JSON.parse(acme.body)).toMatchObject({ host: 'acme.localhost', tenant: 'acme' })
      expect(JSON.parse(globex.body)).toMatchObject({ host: 'globex.localhost', tenant: 'globex' })
    })

    it('reaches a tenant where $fetch does not', async () => {
      // The reason the helper exists: fetch drops the host header.
      const echo = await $fetch<Echo>('/api/echo', { headers: { host: 'acme.localhost' } }).catch(() => null)
      expect(echo?.tenant).not.toBe('acme')
    })

    it('sends the method, headers and body', async () => {
      const res = await fetchWithHost('/api/echo', 'acme.localhost', {
        method: 'POST',
        headers: { 'x-custom': 'yes', 'content-type': 'text/plain' },
        body: 'hello',
      })
      expect(JSON.parse(res.body)).toEqual({ method: 'POST', host: 'acme.localhost', custom: 'yes', body: 'hello', tenant: 'acme' })
    })

    it('keeps the host argument over a host header', async () => {
      const res = await fetchWithHost('/api/echo', 'acme.localhost', { headers: { Host: 'globex.localhost' } })
      expect(JSON.parse(res.body)).toMatchObject({ host: 'acme.localhost', tenant: 'acme' })
    })

    it('answers a 404 without throwing', async () => {
      const res = await fetchWithHost('/api/echo', 'initech.localhost')
      expect(res.status).toBe(404)
      expect(res.body).toContain('Unknown Host')
    })

    it('does not follow a redirect', async () => {
      const res = await fetchWithHost('/moved', 'acme.localhost')
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('/')
    })

    it('returns the headers in lower case', async () => {
      const res = await fetchWithHost('/api/echo', 'acme.localhost')
      expect(res.headers['content-type']).toMatch(/^application\/json/)
    })
  })

  describe('urlWithHost', () => {
    it('keeps the server\'s port and the path', () => {
      const target = new URL(urlWithHost('/dashboard?tab=1', 'acme.localhost'))
      expect(target.hostname).toBe('acme.localhost')
      expect(target.port).toBe(new URL(url('/')).port)
      expect(target.pathname + target.search).toBe('/dashboard?tab=1')
    })
  })
})
