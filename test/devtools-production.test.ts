import { randomUUID } from 'node:crypto'
import { cp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

const COOKIE = 'nuxt-tenancy-override'

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
}

describe('DevTools and development override in a production build', async () => {
  // Use a private copy so production builds never share .nuxt or Vite cache
  // with the running `nuxt dev` server in `test/devtools.test.ts`.
  const rootDir = fileURLToPath(new URL(`./.tmp/devtools-prod-${randomUUID()}`, import.meta.url))
  await cp(fileURLToPath(new URL('./fixtures/devtools', import.meta.url)), rootDir, {
    recursive: true,
    filter: source => !/[\\/](?:\.nuxt|\.output|node_modules|\.data)(?:[\\/]|$)/.test(source),
  })
  afterAll(() => rm(rootDir, { recursive: true, force: true }))

  await setup({ rootDir })

  it.each(['acme.localhost', 'localhost'])('has no DevTools tab on %s', async (host) => {
    const res = await fetchWithHost('/__tenancy/devtools/', host)
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('<title>Tenancy</title>')
    expect((await fetchWithHost('/__tenancy/devtools/icon.svg', host)).status).toBe(404)
  })

  it.each(['acme.localhost', 'localhost', 'initech.localhost'])('has no DevTools or override endpoints on %s', async (host) => {
    const requests = await fetchWithHost('/__tenancy/requests', host)
    expect(requests.status).toBe(404)
    expect(requests.body).not.toContain('"requests"')

    const tenants = await fetchWithHost('/__tenancy/tenants', host)
    expect(tenants.status).toBe(404)
    expect(tenants.body).not.toContain('"seen"')

    const override = await fetchWithHost('/__tenancy/override?host=acme.test', host)
    expect(override.status).toBe(404)
    expect(override.headers['set-cookie']).toBeUndefined()
  })

  it('ignores the development override cookie on the apex and on another tenant', async () => {
    const apex = await fetchWithHost('/__tenancy', 'localhost', { headers: { cookie: `${COOKIE}=host%3Dacme.test` } })
    expect(apex.status).toBe(200)
    expect(JSON.parse(apex.body)).toEqual({
      tenant: null,
      tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' },
    })

    const globex = await fetchWithHost('/', 'globex.localhost', { headers: { accept: 'text/html', cookie: `${COOKIE}=host%3Dacme.localhost` } })
    expect(globex.status).toBe(200)
    expect(globex.headers.location).toBeUndefined()
    expect(globex.body).toContain('globex:Globex')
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
    expect(JSON.parse((await fetchWithHost('/_recorded', 'acme.localhost')).body)).toEqual({ recorded: false })
  })

  it('holds none of the DevTools or override code or assets', async () => {
    const dir = useTestContext().nuxt!.options.nitro.output!.dir!
    const files = await listFiles(dir)
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter(file => file.endsWith('icon.svg'))).toEqual([])
    const markers = [
      '__NUXT_TENANCY_DEVTOOLS__',
      '__tenancy/devtools',
      'nuxt-tenancy:devtools',
      '__tenancy/requests',
      '__tenancy/tenants',
      '_tenancyDevtoolsReport',
      'unknown-host',
      'out-of-scope',
      COOKIE,
      'x-nuxt-tenancy-override',
      '__tenancy/override',
      'Invalid Override',
      '.overridden',
      'overridden:',
      '"overridden"',
      'devOverride',
      'recorderId',
      'trace.lookup',
      'recording.',
    ]
    for (const file of files) {
      if (!/\.(?:m?js|json|html|css)$/.test(file))
        continue
      const contents = await readFile(file, 'utf8')
      for (const marker of markers)
        expect(contents.includes(marker), `${file} contains "${marker}"`).toBe(false)
    }
  })
})
