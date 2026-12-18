import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
}

describe('the DevTools tab in a production build', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/devtools', import.meta.url)),
  })

  it.each(['acme.localhost', 'localhost'])('has no tab on %s', async (host) => {
    const res = await fetchWithHost('/__tenancy/devtools/', host)
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('<title>Tenancy</title>')
    expect((await fetchWithHost('/__tenancy/devtools/icon.svg', host)).status).toBe(404)
  })

  it.each(['acme.localhost', 'localhost', 'initech.localhost'])('has no endpoint of the Requests view on %s', async (host) => {
    const res = await fetchWithHost('/__tenancy/requests', host)
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('"requests"')
  })

  it.each(['acme.localhost', 'localhost', 'initech.localhost'])('has no endpoint of the Tenants view on %s', async (host) => {
    const res = await fetchWithHost('/__tenancy/tenants', host)
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('"seen"')
  })

  it('keeps static and lookup secrets out of browser assets, HTML and bootstrap', async () => {
    const dir = useTestContext().nuxt!.options.nitro.output!.dir!
    const files = await listFiles(join(dir, 'public'))
    expect(files.some(file => file.endsWith('.js'))).toBe(true)
    for (const file of files)
      expect((await readFile(file)).includes('secret-plan'), file).toBe(false)
    for (const host of ['acme.localhost', 'globex.localhost', 'hooli.localhost']) {
      for (const path of ['/', '/__tenancy']) {
        const response = await fetchWithHost(path, host)
        expect(response.status).toBe(200)
        expect(response.body).not.toContain('secret-plan')
      }
    }
  })

  it('records nothing', async () => {
    // A request that `nuxt dev` would record leaves no function for the app
    // to report to, which is how a recorded request is told apart.
    expect(JSON.parse((await fetchWithHost('/_recorded', 'acme.localhost')).body)).toEqual({ recorded: false })
    expect((await fetchWithHost('/__tenancy/requests', 'acme.localhost')).status).toBe(404)
  })

  it('holds none of its code or assets', async () => {
    const dir = useTestContext().nuxt!.options.nitro.output!.dir!
    const files = await listFiles(dir)
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter(file => file.endsWith('icon.svg'))).toEqual([])
    for (const file of files) {
      if (!/\.(?:m?js|json|html|css)$/.test(file))
        continue
      const contents = await readFile(file, 'utf8')
      for (const marker of ['__NUXT_TENANCY_DEVTOOLS__', '__tenancy/devtools', 'nuxt-tenancy:devtools', '__tenancy/requests', '__tenancy/tenants', '_tenancyDevtoolsReport', 'unknown-host', 'out-of-scope'])
        expect(contents.includes(marker), `${file} contains "${marker}"`).toBe(false)
    }
  })
})
