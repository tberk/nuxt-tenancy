import { describe, expect, it, vi } from 'vitest'
import { getContextTenant, runWithTenant } from '../../src/runtime/server/tenant-context'

vi.mock('../../src/runtime/server/options', () => ({ getOptions: () => ({ tenants: null }) }))

class Row {
  id = 'acme'
}

describe('runWithTenant', () => {
  const primary = { domain: 'acme.io' }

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
    [new Row(), /Supply a plain object/],
    [{ id: 'acme', primary, addresses: [primary] }, /both "addresses" and "primary"/],
  ] as const)('rejects %j before running the job', (input, message) => {
    const job = vi.fn()
    expect(() => runWithTenant(input as never, job)).toThrow(message)
    expect(job).not.toHaveBeenCalled()
  })
})
