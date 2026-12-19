import { execFile } from 'node:child_process'
import { cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const tmp = fileURLToPath(new URL('./.tmp/', import.meta.url))
// The module builder treats files below a node_modules directory as external,
// so the package is built apart and linked into an app.
const pkg = `${tmp}package`
const app = `${tmp}app`

/** Runs a module script in the app, as an app's own code would run. */
async function runInApp(code: string): Promise<string> {
  const { stdout } = await exec(process.execPath, ['--input-type=module', '-e', code], { cwd: app })
  return stdout.trim()
}

describe('the built package', () => {
  let packedFiles: string[] = []

  beforeAll(async () => {
    await Promise.all([app, pkg].map(dir => rm(dir, { recursive: true, force: true })))
    await mkdir(`${app}/node_modules`, { recursive: true })
    for (const file of ['src', 'client', 'build.config.ts', 'package.json', 'README.md', 'LICENSE'])
      await cp(`${root}${file}`, `${pkg}/${file}`, { recursive: true })
    // Fails on an export that the build does not produce.
    await exec(process.execPath, [fileURLToPath(new URL('./dist/cli.mjs', import.meta.resolve('@nuxt/module-builder/package.json'))), 'build'], { cwd: pkg })
    // The client of the DevTools tab, as `prepack` builds it after the module.
    await exec(process.execPath, [fileURLToPath(new URL('./bin/vite.js', import.meta.resolve('vite/package.json'))), 'build', 'client', '--logLevel', 'warn'], { cwd: pkg })
    const { stdout } = await exec('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: pkg })
    packedFiles = (JSON.parse(stdout) as { files: { path: string }[] }[])[0]!.files.map(file => file.path)
    await symlink('../../package', `${app}/node_modules/nuxt-tenancy`, 'dir')
    await writeFile(`${app}/package.json`, JSON.stringify({ private: true, type: 'module' }))
  }, 120_000)

  afterAll(async () => {
    await Promise.all([app, pkg].map(dir => rm(dir, { recursive: true, force: true })))
  })

  it('checks tenant data across Nuxt projects and the published helpers', async () => {
    await cp(`${root}test/fixtures/types`, app, { recursive: true })
    const nuxt = fileURLToPath(new URL('./bin/nuxt.mjs', import.meta.resolve('nuxt/package.json')))
    const tsc = fileURLToPath(new URL('./bin/tsc', import.meta.resolve('typescript/package.json')))
    await exec(process.execPath, [nuxt, 'prepare'], { cwd: app, env: { ...process.env, NUXT_TELEMETRY_DISABLED: '1' } })
    const { stdout } = await exec(process.execPath, [tsc, '--build'], { cwd: app }).catch((error) => {
      throw new Error(error.stdout || error.message)
    })
    expect(stdout).toBe('')
  }, 120_000)

  it('publishes the test helpers', () => {
    for (const entry of ['e2e', 'runtime', 'state'])
      expect(packedFiles).toEqual(expect.arrayContaining([`dist/runtime/test-utils/${entry}.js`, `dist/runtime/test-utils/${entry}.d.ts`]))
  })

  it('resolves nuxt-tenancy/test-utils/e2e and loads it in Node', async () => {
    const out = await runInApp(`
      const url = import.meta.resolve('nuxt-tenancy/test-utils/e2e')
      const helpers = await import(url)
      console.log(JSON.stringify({ url, exports: Object.keys(helpers).sort() }))
    `)
    const { url, exports } = JSON.parse(out)
    expect(url).toMatch(/\/\.tmp\/package\/dist\/runtime\/test-utils\/e2e\.js$/)
    expect(exports).toEqual(['fetchWithHost', 'urlWithHost'])
  })

  it('resolves nuxt-tenancy/test-utils/runtime with its types', async () => {
    const url = await runInApp(`console.log(import.meta.resolve('nuxt-tenancy/test-utils/runtime'))`)
    expect(url).toMatch(/\/\.tmp\/package\/dist\/runtime\/test-utils\/runtime\.js$/)
    const types = await readFile(fileURLToPath(url).replace(/\.js$/, '.d.ts'), 'utf8')
    expect(types).toContain('export declare function mockTenant(')
    expect(types).toMatch(/export type \{ MockTenancyOptions, MockTenantInput \}/)
  })

  it('publishes the client of the DevTools tab', async () => {
    expect(packedFiles).toEqual(expect.arrayContaining(['dist/client/index.html', 'dist/client/icon.svg']))
    expect(packedFiles.some(file => /^dist\/client\/assets\/.+\.js$/.test(file))).toBe(true)
    // Its source stays out of the package.
    expect(packedFiles.filter(file => file.startsWith('client/'))).toEqual([])
    // The page loads its assets relative to the URL it is served at.
    const page = await readFile(`${pkg}/dist/client/index.html`, 'utf8')
    expect(page).toMatch(/src="\.\/assets\//)
  })

  describe.each([
    { baseURL: '/app', dev: true },
    { baseURL: '/app/', dev: true },
    { baseURL: '/app/', dev: false },
  ])('the installed module function under $baseURL with dev=$dev', async ({ baseURL, dev }) => {
    const rootDir = `${tmp}devtools-installed`
    const switches = [['globex', 'acme'], ['acme', 'globex']] as const
    beforeAll(async () => {
      await rm(rootDir, { recursive: true, force: true })
      const installed = `${rootDir}/node_modules/nuxt-tenancy`
      await cp(`${pkg}/dist`, `${installed}/dist`, { recursive: true })
      await cp(`${pkg}/package.json`, `${installed}/package.json`)
      // Importing the module function bypasses Nuxt's automatic inlining
      // for a module registered by package name.
      await writeFile(`${rootDir}/nuxt.config.ts`, `
        import tenancy from 'nuxt-tenancy'
        export default defineNuxtConfig({
          app: { baseURL: '${baseURL}' },
          modules: [tenancy],
          devtools: { enabled: true, disableAuthorization: true },
          routeRules: { '/__tenancy/**': { headers: { 'Cache-Control': 'public, max-age=60' } } },
          tenancy: {
            rootDomains: ['localhost'], tenants: ['acme', 'globex'],
            ignorePaths: ['/__tenancy/override', '/__tenancy/requests', '/__tenancy/tenants'],
          },
          compatibilityDate: 'latest',
        })
      `)
      await writeFile(`${rootDir}/app.vue`, `
        <script setup>
        const tenant = useTenant()
        </script>
        <template><p>{{ tenant?.id }}</p></template>
      `)
    })
    afterAll(() => rm(rootDir, { recursive: true, force: true }))
    await setup({ rootDir, dev, env: dev ? { TEST: '', VITEST: '', NODE_ENV: 'development' } : {} })

    if (!dev) {
      it('bundles server aliases in production and ignores forged simulation cookies', async () => {
        for (const [real, simulated] of switches) {
          const host = real + '.localhost'
          const headers = { cookie: 'nuxt-tenancy-override=host%3D' + simulated + '.localhost' }
          const page = await fetchWithHost('/app/', host, { headers })
          expect(page.status).toBe(200)
          expect(page.body).toContain(`<p>${real}</p>`)
          const bootstrap = await fetchWithHost('/app/__tenancy', host, { headers })
          expect(JSON.parse(bootstrap.body).tenancy.tenantId).toBe(real)
        }
      })
      return
    }

    it('protects the development endpoints even when excluded from resolution', async () => {
      for (const host of ['globex.localhost', 'acme.localhost']) {
        for (const endpoint of ['override', 'tenants', 'requests']) {
          const res = await fetchWithHost('/app/__tenancy/' + endpoint, host)
          expect(res.status).toBe(200)
          expect(res.headers['cache-control']).toBe('no-store')
        }
      }
    })

    it('sets and clears the simulation at the same base as the default destination', async () => {
      for (const [real, simulated] of switches) {
        const host = real + '.localhost'
        const change = await fetchWithHost('/app/__tenancy/override?host=' + simulated + '.localhost', host)
        expect(change.status).toBe(302)
        expect(change.headers.location).toBe('/app/')
        expect(change.headers['cache-control']).toBe('no-store')
        const cookie = change.headers['set-cookie']!.find(value => value.includes('Path=/app/'))!
        expect(cookie).toContain('host%3D' + simulated + '.localhost')
        const headers = { cookie: cookie.split(';')[0]! }
        expect((await fetchWithHost('/app/', host, { headers })).body).toContain(`<p>${simulated}</p>`)
        const clear = await fetchWithHost('/app/__tenancy/override/?clear', host, { headers })
        expect(clear.status).toBe(302)
        expect(clear.headers.location).toBe('/app/')
        expect(clear.headers['cache-control']).toBe('no-store')
        expect(clear.headers['set-cookie']).toContain('nuxt-tenancy-override=; Max-Age=0; Path=/app/')
        if (baseURL === '/app')
          expect(clear.headers['set-cookie']).toContain('nuxt-tenancy-override=; Max-Age=0; Path=/app')
        expect((await fetchWithHost('/app/', host)).body).toContain(`<p>${real}</p>`)
      }
    })

    it('bundles server aliases, serves the built client and keeps simulation under the base', async () => {
      const host = 'globex.localhost'
      const tab = await fetchWithHost('/app/__tenancy/devtools/', host)
      expect(tab.status).toBe(200)
      const script = tab.body.match(/src="\.\/(assets\/[^"]+\.js)"/)?.[1]
      expect(script).toBeTruthy()
      expect((await fetchWithHost('/app/__tenancy/devtools/' + script, host)).status).toBe(200)
      const change = await fetchWithHost('/app/__tenancy/override?host=acme.localhost&to=/app/', host)
      expect(change.status).toBe(302)
      expect(change.headers.location).toBe('/app/')
      expect(change.headers['set-cookie']?.toString()).toContain('Path=/app/')
      const headers = { cookie: 'nuxt-tenancy-override=host%3Dacme.localhost' }
      const page = await fetchWithHost('/app/', host, { headers })
      expect(page.status).toBe(200)
      expect(page.body).toContain('<p>acme</p>')
      const tenants = await fetchWithHost('/app/__tenancy/tenants', host, { headers })
      expect(JSON.parse(tenants.body)).toMatchObject({ baseURL: '/app/', override: { current: { host: 'acme.localhost' } } })
      const log = await fetchWithHost('/app/__tenancy/requests', host)
      expect(JSON.parse(log.body).requests).toContainEqual(expect.objectContaining({ host, path: '/', simulatedHost: 'acme.localhost' }))
      const escape = await fetchWithHost('/app/__tenancy/override?clear&to=/app/../outside', host)
      expect(escape.status).toBe(400)
      expect(escape.headers['set-cookie']).toBeUndefined()
    })
  })

  it('does not bundle Vite into the module', async () => {
    // Vite builds the client from its source in this repository only.
    const module = await readFile(`${pkg}/dist/module.mjs`, 'utf8')
    expect(module).toMatch(/import\(['"]vite['"]\)/)
  })

  it('keeps the app out of the request helpers', async () => {
    // The request helpers run in Node, where the app's aliases do not resolve.
    const e2e = await readFile(`${pkg}/dist/runtime/test-utils/e2e.js`, 'utf8')
    expect(e2e).not.toMatch(/from ["']#/)
  })
})
