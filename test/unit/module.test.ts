import { describe, expect, it } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import NuxtTenancy from '../../src/module'
import { resolveOptions } from '../../src/runtime/shared'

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
