import { describe, expect, it, vi } from 'vitest'
import { getContextTenant, runWithTenant } from '../../src/runtime/server/tenant-context'
import { getOptions } from '../../src/runtime/server/options'
import { resolveOptions } from '../../src/runtime/shared/options'

vi.mock('../../src/runtime/server/options', () => ({ getOptions: vi.fn() }))

class Row {
  id = 'acme'
}

describe('runWithTenant', () => {
  const primary = { domain: 'acme.io' }

  it('selects only exact configured IDs, even when lookup or wildcard matching is available', () => {
    const roots = { rootDomains: ['localhost'] } as const
    const job = vi.fn()
    for (const options of [
      resolveOptions(roots, true),
      resolveOptions({ ...roots, wildcardSubdomains: true }),
      resolveOptions({ ...roots, tenants: [] }),
      resolveOptions({ ...roots, tenants: [{ id: 'Acme', private: { plan: 'pro' } }] }, true),
    ]) {
      vi.mocked(getOptions).mockReturnValue(options)
      expect(() => runWithTenant('acme', job)).toThrow(/not in "tenants"/)
    }
    expect(job).not.toHaveBeenCalled()
    expect(runWithTenant('Acme', getContextTenant)).toBe(getOptions().index.byId.get('Acme'))
  })

  it('restores a frozen snapshot after nested failures and isolates overlapping jobs', async () => {
    const row = { id: 'acme', private: { account: { plan: 'pro' } } }
    const gate = Promise.withResolvers<undefined>()
    const first = runWithTenant(row, async () => {
      const outer = getContextTenant()!
      await gate.promise
      expect(outer.private).toEqual({ account: { plan: 'pro' } })
      expect(Object.isFrozen(Object.values(outer.private)[0])).toBe(true)
      expect(() => runWithTenant({ id: 'Acme' }, () => {
        throw new Error('sync')
      })).toThrow('sync')
      expect(getContextTenant()).toBe(outer)
      await expect(runWithTenant({ id: 'Acme' }, async () => {
        await Promise.resolve()
        expect(getContextTenant()?.id).toBe('Acme')
        throw new Error('async')
      })).rejects.toThrow('async')
      expect(getContextTenant()).toBe(outer)
      throw new Error('outer')
    })
    row.private.account.plan = 'changed'
    expect(getContextTenant()).toBeNull()
    await runWithTenant({ id: 'Acme' }, async () => {
      gate.resolve(undefined)
      await expect(first).rejects.toThrow('outer')
      expect(getContextTenant()?.id).toBe('Acme')
    })
    expect(getContextTenant()).toBeNull()
  })

  it('accepts either source and restores the outer tenant', () => {
    runWithTenant({ id: 'acme', addresses: undefined, primary }, () => {
      const outer = getContextTenant()
      expect(outer).toStrictEqual({ id: 'acme', public: {}, private: {}, primary })
      runWithTenant({ id: 'globex', addresses: [{ subdomain: 'globex' }], primary: undefined }, () => {
        expect(getContextTenant()).toStrictEqual({ id: 'globex', public: {}, private: {}, primary: { subdomain: 'globex' } })
      })
      expect(getContextTenant()).toBe(outer)
    })
    expect(getContextTenant()).toBeNull()
  })

  it.each([
    [{ id: 'acme', plan: 'pro' }, /runWithTenant\(\) got tenant "acme" with an unexpected field "plan".*under "private" or "public"/],
    [{ id: 'acme', plan: undefined }, /unexpected field "plan"/],
    [{ id: 'acme', private: null }, /"private" field.*plain object/],
    [{ id: 'acme', private: new Date() }, /"private" field.*plain object/],
    [{ id: 'acme', private: { plans: new Map() } }, /non-serializable/],
    [{ id: 'acme', addresses: [{ domain: 'acme.test' }], public: { date: new Date() } }, /non-serializable/],
    [new Row(), /Supply a plain object/],
    [{ id: 'acme', primary, addresses: [primary] }, /both "addresses" and "primary"/],
  ] as const)('rejects %j before running the job', (input, message) => {
    const job = vi.fn()
    expect(() => runWithTenant(input as never, job)).toThrow(message)
    expect(job).not.toHaveBeenCalled()
  })
})
