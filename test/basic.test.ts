import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from './utils'

describe('empty module', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  })

  it('builds with the expected Nitro major', () => {
    const nitroMajor = useTestContext().nuxt?.options._nitroMajor ?? 2
    // CI sets NITRO_MAJOR on each leg, so a leg that silently falls back to the
    // other Nitro version fails here instead of passing for the wrong reason.
    if (process.env.NITRO_MAJOR) {
      expect(nitroMajor).toBe(Number(process.env.NITRO_MAJOR))
    }
    expect([2, 3]).toContain(nitroMajor)
  })

  it('renders the index page', async () => {
    const html = await $fetch<string>('/')
    expect(html).toContain('<div>basic</div>')
  })

  it('runs a server route that imports only from nuxt/server', async () => {
    const res = await fetchWithHost('/api/host', 'acme.localhost')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ host: 'acme.localhost' })
  })
})
