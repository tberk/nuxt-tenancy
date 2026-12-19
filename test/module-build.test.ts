import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { getNitroVersion, loadNuxt } from '@nuxt/kit'
import NuxtTenancy from '../src/module'
import { nitroMajor } from './cache-rule'
import { DEVTOOLS_REQUESTS_ENDPOINT, DEVTOOLS_TENANTS_ENDPOINT } from '../src/runtime/shared/devtools'
import { OVERRIDE_ENDPOINT } from '../src/runtime/shared/override'

vi.mock(import('@nuxt/kit'), async (importOriginal) => {
  const kit = await importOriginal()
  return { ...kit, getNitroVersion: vi.fn(kit.getNitroVersion) }
})

const hostsFixture = fileURLToPath(new URL('./fixtures/hosts', import.meta.url))
const contextFixture = fileURLToPath(new URL('./fixtures/context', import.meta.url))

/** Temporarily clears test runner env vars so `@nuxt/devtools` initializes as in `nuxt dev`. */
async function withoutTestEnv<T>(fn: () => Promise<T>): Promise<T> {
  const saved = { TEST: process.env.TEST, VITEST: process.env.VITEST, NODE_ENV: process.env.NODE_ENV }
  delete process.env.TEST
  delete process.env.VITEST
  process.env.NODE_ENV = 'development'
  try {
    return await fn()
  }
  finally {
    if (saved.TEST !== undefined)
      process.env.TEST = saved.TEST
    if (saved.VITEST !== undefined)
      process.env.VITEST = saved.VITEST
    if (saved.NODE_ENV !== undefined)
      process.env.NODE_ENV = saved.NODE_ENV
    else
      delete process.env.NODE_ENV
  }
}

describe('module setup', () => {
  it('rejects an unsupported Nitro major before choosing a runtime adapter', async () => {
    const nuxt = await loadNuxt({ cwd: hostsFixture, ready: false })
    try {
      vi.mocked(getNitroVersion).mockReturnValueOnce(4)
      await expect(nuxt.runWithContext(() => NuxtTenancy({ tenants: ['acme'] }, nuxt))).rejects.toThrow('Use a Nuxt server builder with Nitro v2 or v3.')
    }
    finally {
      await nuxt.close()
    }
  })

  it('uses the running Nuxt builder when the app root is outside the workspace', async ({ onTestFinished }) => {
    const rootDir = await mkdtemp(join(tmpdir(), 'nuxt-tenancy-site-'))
    onTestFinished(() => rm(rootDir, { recursive: true, force: true }))
    const workspaceDir = fileURLToPath(new URL('../', import.meta.url))
    const nuxt = await loadNuxt({
      cwd: hostsFixture,
      ready: false,
      overrides: {
        rootDir,
        workspaceDir,
        modulesDir: [join(workspaceDir, 'node_modules')],
        modules: ['nuxt-site-config'],
        tenancy: { tenants: ['acme', 'globex'], siteConfig: nitroMajor !== 3 },
      },
    })
    try {
      nuxt.hook('nitro:init', (nitro) => {
        // Even with injection off, v3 needs the reset before Site Config initializes.
        expect(nitro.options.plugins.some(path => path.includes('site-config-v3'))).toBe(nitroMajor === 3)
      })
      await nuxt.ready()
      const module = nuxt.options.nitro.virtual?.['#nuxt-tenancy/site-config']
      expect(typeof module === 'function' ? await module() : module).toContain('#site-config/server')
    }
    finally {
      await nuxt.close()
    }
  })

  it.each(['absent', 'disabled', 'unverified', 'unverified with injection off'])('omits the Site Config import and reset when %s', async (mode) => {
    const nuxt = await loadNuxt({
      cwd: hostsFixture,
      ready: false,
      overrides: {
        modules: mode === 'absent' ? [] : [['nuxt-site-config', { enabled: mode !== 'disabled' }]],
        tenancy: { siteConfig: mode !== 'unverified with injection off' },
      },
    })
    try {
      if (mode.startsWith('unverified')) {
        nuxt.hook('modules:done', () => {
          const site = nuxt.options._installedModules.find(m => m.meta.name === 'nuxt-site-config')!
          site.meta.version = '5.3.0'
        })
      }
      nuxt.hook('nitro:init', (nitro) => {
        expect(nitro.options.plugins.some(path => path.includes('site-config-v3'))).toBe(false)
      })
      await nuxt.ready()
      const module = nuxt.options.nitro.virtual?.['#nuxt-tenancy/site-config']
      expect(typeof module === 'function' ? await module() : module).toBe('export default null')
    }
    finally {
      await nuxt.close()
    }
  })

  it.runIf(nitroMajor === 3).each(['mixed separators', 'missing reset', 'late reset'])('checks v3 isolation with injection off (%s)', async (mode) => {
    const nuxt = await loadNuxt({
      cwd: hostsFixture,
      ready: false,
      overrides: { modules: ['nuxt-site-config'], tenancy: { siteConfig: false } },
    })
    try {
      nuxt.hook('nitro:init', (nitro) => {
        const plugins = nitro.options.plugins
        const reset = plugins.find(path => path.includes('site-config-v3'))!
        expect(reset).toBeDefined()
        if (mode === 'mixed separators') {
          nitro.options.plugins = plugins.map(path => path.replaceAll('/', '\\'))
          return
        }
        nitro.options.plugins = plugins.filter(path => path !== reset)
        if (mode === 'late reset')
          nitro.options.plugins.push(reset)
      })
      if (mode === 'mixed separators')
        await nuxt.ready()
      else
        await expect(nuxt.ready()).rejects.toThrow('Nitro v3 must isolate nested requests')
    }
    finally {
      await nuxt.close()
    }
  })

  it('rejects wildcardSubdomains when server/tenancy.ts exists', async () => {
    const nuxt = await loadNuxt({ cwd: contextFixture, ready: false, overrides: { tenancy: { wildcardSubdomains: true } } })
    try {
      await expect(nuxt.ready()).rejects.toThrow(/cannot be combined with a server\/tenancy resolver/)
    }
    finally {
      await nuxt.close()
    }
  })

  it('watches Windows resolver paths, configures Vite allowedHosts and disables devOverride and DevTools when turned off', async () => {
    await withoutTestEnv(async () => {
      const nuxt = await loadNuxt({
        cwd: hostsFixture,
        dev: true,
        overrides: {
          test: false,
          serverDir: 'C:/demo/server',
          devtools: { enabled: false },
          vite: { server: { allowedHosts: ['app.test'] } },
          tenancy: {
            devOverride: false,
            tenants: ['acme', { id: 'globex', addresses: [{ domain: 'Globex.TEST' }, { domain: 'shop.localhost' }] }],
          },
        },
      })
      try {
        for (const extension of ['ts', 'mts', 'js', 'mjs'])
          expect(nuxt.options.watch).toContain(`C:/demo/server/tenancy.${extension}`)
        expect(nuxt.options.vite.server?.allowedHosts).toEqual(['app.test', '.eu.localhost', '.localhost', 'globex.test'])

        const routes = nuxt.options.serverHandlers.map(handler => handler.route)
        expect(routes).not.toContain(OVERRIDE_ENDPOINT)
        expect(routes).not.toContain(DEVTOOLS_REQUESTS_ENDPOINT)
        expect(routes).not.toContain(DEVTOOLS_TENANTS_ENDPOINT)
        expect(nuxt.options.plugins.some(plugin => String(typeof plugin === 'string' ? plugin : plugin.src).includes('runtime/app/devtools'))).toBe(false)

        const virtual = nuxt.options.nitro.virtual ?? {}
        const readVirtual = async (name: string) => {
          const entry = virtual[name]
          return typeof entry === 'function' ? await entry() : entry
        }
        expect(await readVirtual('#nuxt-tenancy/override')).toBe('export default null')
        expect(await readVirtual('#nuxt-tenancy/recorder')).toBe('export default null')
      }
      finally {
        await nuxt.close()
      }
    })
  })

  it('sets up the DevTools tab even when @nuxt/devtools is registered before nuxt-tenancy', async () => {
    await withoutTestEnv(async () => {
      const nuxt = await loadNuxt({
        cwd: hostsFixture,
        dev: true,
        overrides: {
          test: false,
          modules: ['@nuxt/devtools', NuxtTenancy],
          devtools: { enabled: true, disableAuthorization: true },
        },
      })
      try {
        const routes = nuxt.options.serverHandlers.map(handler => handler.route)
        expect(routes).toContain(DEVTOOLS_REQUESTS_ENDPOINT)
        expect(routes).toContain(DEVTOOLS_TENANTS_ENDPOINT)
        expect(nuxt.options.plugins.some(plugin => String(typeof plugin === 'string' ? plugin : plugin.src).includes('runtime/app/devtools'))).toBe(true)

        const recorder = nuxt.options.nitro.virtual?.['#nuxt-tenancy/recorder']
        expect(typeof recorder === 'function' ? await recorder() : recorder).toContain('recorder')
      }
      finally {
        await nuxt.close()
      }
    })
  })
})
