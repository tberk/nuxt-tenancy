import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveHost } from '../../src/runtime/server/resolver'
import { resolveOptions } from '../../src/runtime/shared'

const resolver = vi.hoisted(() => ({ resolve: vi.fn(), cache: { maxAge: 60 } }))
vi.mock('#nuxt-tenancy/resolver', () => ({ default: resolver }))
vi.mock('#nuxt-tenancy/override', () => ({ default: null }))
vi.mock('../../src/runtime/server/options', () => ({ getOptions: vi.fn() }))
vi.mock('nuxt/server', () => ({ createError: (input: unknown) => input }))

describe('resolver diagnostics', () => {
  afterEach(() => {
    resolver.cache.maxAge = 60
    resolver.resolve.mockReset()
    vi.restoreAllMocks()
  })

  it.each([
    ['exception', () => resolver.resolve.mockRejectedValue(Object.assign(new Error('database unavailable'), { token: 'private-token' })), 'database unavailable'],
    ['non-error object', () => resolver.resolve.mockRejectedValue({ token: 'private-token' }), 'No error message available'],
    ['unreadable stack', () => resolver.resolve.mockRejectedValue(Object.defineProperty(new Error('lookup failed'), 'stack', {
      get() { throw new Error('private-token') },
    })), 'No error message available'],
    ['invalid result', () => resolver.resolve.mockReturnValue(undefined), 'an invalid tenant'],
    ['configured ID', () => resolver.resolve.mockReturnValue('acme'), 'a configured tenant ID'],
    ['invalid cache', () => { resolver.cache.maxAge = -1 }, 'cache.maxAge'],
  ] as const)('reports %s on stderr and throws only the generic error', async (_, setup, diagnostic) => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    setup()

    const options = resolveOptions({ rootDomains: ['localhost'], tenants: ['acme', 'globex'] }, true)
    await expect(resolveHost(options, 'shop.test')).rejects.toEqual({ status: 500, statusText: 'Tenant Resolution Failed' })
    expect(stderr).toHaveBeenCalledOnce()
    const output = stderr.mock.calls[0]![0]
    expect(output).toContain('[nuxt-tenancy] The tenant resolver failed:')
    expect(output).toContain(diagnostic)
    expect(output).not.toContain('private-token')
    expect(consoleError).not.toHaveBeenCalled()
  })
})
