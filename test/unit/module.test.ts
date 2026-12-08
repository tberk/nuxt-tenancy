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
