import { fileURLToPath } from 'node:url'
import { getNitroVersion, loadNuxt } from '@nuxt/kit'
import { describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import NuxtTenancy from '../../src/module'
import { getDefaultResolvers, resolveOptions } from '../../src/runtime/shared'

vi.mock(import('@nuxt/kit'), async (importOriginal) => {
  const kit = await importOriginal()
  return { ...kit, getNitroVersion: vi.fn(kit.getNitroVersion) }
})

function fakeNuxt(tenancy: Record<string, unknown>) {
  return { options: { tenancy } } as unknown as Nuxt
}

describe('module options', () => {
  it('does not merge default resolvers into a configured list', async () => {
    const options = await NuxtTenancy.getOptions!({}, fakeNuxt({ resolvers: ['subdomain'] }))
    expect(resolveOptions(options).resolvers).toEqual(['subdomain'])
  })

  it('applies the default resolver order when none is configured', async () => {
    const options = await NuxtTenancy.getOptions!({}, fakeNuxt({}))
    expect(resolveOptions(options).resolvers).toEqual(['customDomain', 'subdomain'])
  })

  it('explains how to replace path tenancy at build time', async () => {
    const cwd = fileURLToPath(new URL('../fixtures/hosts', import.meta.url))
    const tenancy = { tenants: ['acme', 'globex'], resolvers: ['subdomain', 'path'] }
    const nuxt = await loadNuxt({ cwd, ready: false, overrides: { tenancy: tenancy as never } })
    try {
      await expect(nuxt.ready()).rejects.toThrow(/Remove "path" from "resolvers".*subdomains or custom domains.*Nuxt routes/)
    }
    finally {
      await nuxt.close()
    }
  })

  it('rejects an unsupported Nitro major before choosing a runtime adapter', async () => {
    const cwd = fileURLToPath(new URL('../fixtures/hosts', import.meta.url))
    const nuxt = await loadNuxt({ cwd, ready: false })
    try {
      vi.mocked(getNitroVersion).mockReturnValueOnce(4)
      await expect(nuxt.runWithContext(() => NuxtTenancy({ tenants: ['acme'] }, nuxt))).rejects.toThrow('Use a Nuxt server builder with Nitro v2 or v3.')
    }
    finally {
      await nuxt.close()
    }
  })

  it('watches each resolver extension using Nuxt paths on Windows', async () => {
    const cwd = fileURLToPath(new URL('../fixtures/hosts', import.meta.url))
    const nuxt = await loadNuxt({ cwd, dev: true, overrides: { serverDir: 'C:/demo/server', tenancy: { tenants: ['acme'] } } })
    try {
      for (const extension of ['ts', 'mts', 'js', 'mjs'])
        expect(nuxt.options.watch).toContain(`C:/demo/server/tenancy.${extension}`)
    }
    finally {
      await nuxt.close()
    }
  })

  it('adds only exact domains outside the Vite root patterns and preserves app hosts', async () => {
    const cwd = fileURLToPath(new URL('../fixtures/hosts', import.meta.url))
    const nuxt = await loadNuxt({
      cwd,
      dev: true,
      overrides: {
        vite: { server: { allowedHosts: ['app.test'] } },
        tenancy: { tenants: ['acme', { id: 'globex', addresses: [{ domain: 'Globex.TEST' }, { domain: 'shop.localhost' }] }] },
      },
    })
    try {
      expect(nuxt.options.vite.server?.allowedHosts).toEqual(['app.test', '.eu.localhost', '.localhost', 'globex.test'])
    }
    finally {
      await nuxt.close()
    }
  })

  it.each([
    [true, /cannot be combined with a server\/tenancy resolver/],
    ['false', /must be true or false/],
  ] as const)('checks wildcardSubdomains %j when server/tenancy.ts exists', async (wildcardSubdomains, message) => {
    const cwd = fileURLToPath(new URL('../fixtures/context', import.meta.url))
    // Exclude lookup from the list so only discovery of the file can trigger the conflict.
    const tenancy = { wildcardSubdomains, resolvers: ['subdomain'] }
    const nuxt = await loadNuxt({ cwd, ready: false, overrides: { tenancy: tenancy as never } })
    try {
      await expect(nuxt.ready()).rejects.toThrow(message)
    }
    finally {
      await nuxt.close()
    }
  })
})

describe('getDefaultResolvers', () => {
  it('uses the built-in resolvers without a lookup resolver', () => {
    expect(getDefaultResolvers({ lookup: false })).toEqual(['customDomain', 'subdomain'])
  })

  it('runs lookup after both configured address kinds', () => {
    expect(getDefaultResolvers({ lookup: true })).toEqual(['customDomain', 'subdomain', 'lookup'])
  })
})
