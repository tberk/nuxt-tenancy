import { fileURLToPath } from 'node:url'
import { loadNuxt } from '@nuxt/kit'
import { describe, expect, it } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import NuxtTenancy from '../../src/module'
import { getDefaultResolvers, resolveOptions } from '../../src/runtime/shared'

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

  it('runs the lookup resolver after the built-in ones with a tenants list', () => {
    expect(getDefaultResolvers({ lookup: true, tenants: ['acme'] })).toEqual(['customDomain', 'subdomain', 'lookup'])
  })

  it('leaves subdomain to the lookup resolver without a tenants list', () => {
    expect(getDefaultResolvers({ lookup: true })).toEqual(['customDomain', 'lookup'])
  })
})
