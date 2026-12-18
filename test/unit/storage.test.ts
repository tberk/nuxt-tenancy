import { describe, expect, it, vi } from 'vitest'
import { defineTenantCachedFunction, tenantStorageKey, useTenantStorage } from '../../src/runtime/server/storage'
import { runWithTenant } from '../../src/runtime/server/tenant-context'

const storage = vi.hoisted(() => ({ setItem: vi.fn(), getKeys: vi.fn(), getMount: vi.fn(), watch: vi.fn() }))
vi.mock('#nuxt-tenancy/nitro', () => ({ default: { useStorage: () => storage } }))
vi.mock('../../src/runtime/server/options', () => ({ getOptions: vi.fn() }))
vi.mock('nuxt/server', () => ({ createError: (input: unknown) => input }))

describe('tenant key boundaries', () => {
  it.each(['', ' ', ':/:', 'data?debug', 'data/../other', './data'])('rejects base %j before using any store', (base) => {
    for (const id of ['acme', 'Acme']) {
      runWithTenant({ id }, () => {
        expect(() => tenantStorageKey(base, 'key')).toThrow(TypeError)
        expect(() => useTenantStorage(base)).toThrow(TypeError)
      })
    }
    for (const field of ['base', 'group', 'name'])
      expect(() => defineTenantCachedFunction(() => 1, { [field]: base })).toThrow(/\[nuxt-tenancy\]/)
  })

  it.each(['', '///', '?only', '../sibling', 'entry/./key', 'hidden$'])('rejects invalid key or prefix %j before accessing storage', async (key) => {
    await runWithTenant({ id: 'acme' }, async () => {
      const scoped = useTenantStorage('data')
      expect(() => tenantStorageKey('data', key)).toThrow(TypeError)
      await expect(scoped.setItem(key, 'value')).rejects.toThrow(TypeError)
      await expect(scoped.getKeys(key)).rejects.toThrow(TypeError)
      await expect(scoped.clear(key)).rejects.toThrow(TypeError)
      expect(storage.setItem).not.toHaveBeenCalled()
      expect(storage.getKeys).not.toHaveBeenCalled()
    })
  })

  it('only exposes operations scoped to the tenant', () => {
    const scoped = runWithTenant({ id: 'Acme' }, () => useTenantStorage('data'))
    expect(scoped).not.toHaveProperty('getMount')
    expect(scoped).not.toHaveProperty('watch')
  })
})
