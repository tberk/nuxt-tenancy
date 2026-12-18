import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { getNitroVersion, loadNuxt } from '@nuxt/kit'
import NuxtTenancy from '../src/module'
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
