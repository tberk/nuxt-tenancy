import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

const COOKIE = 'nuxt-tenancy-override'

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
}

describe('development override in a production build', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/override', import.meta.url)),
  })

  it('has no endpoint', async () => {
    const res = await fetchWithHost('/__tenancy/override?host=acme.test', 'localhost')
    expect(res.status).toBe(404)
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('ignores the cookie', async () => {
    const res = await fetchWithHost('/api/tenant', 'localhost', { headers: { cookie: `${COOKIE}=host%3Dacme.test` } })
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({
      tenant: null,
      tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' },
    })
  })

  it('serves the real alias even with another tenant’s cookie', async () => {
    const res = await fetchWithHost('/', 'globex.localhost', { headers: { accept: 'text/html', cookie: `${COOKIE}=host%3Dacme.localhost` } })
    expect(res.status).toBe(200)
    expect(res.headers.location).toBeUndefined()
    expect(res.body).toContain('globex:Globex')
  })

  it('holds none of its code', async () => {
    const dir = useTestContext().nuxt!.options.nitro.output!.dir!
    const files = await listFiles(dir)
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      if (!/\.(?:m?js|json|html)$/.test(file))
        continue
      const contents = await readFile(file, 'utf8')
      for (const marker of [COOKIE, 'x-nuxt-tenancy-override', '__tenancy/override', 'Invalid Override'])
        expect(contents.includes(marker), `${file} contains "${marker}"`).toBe(false)
    }
  })
})
