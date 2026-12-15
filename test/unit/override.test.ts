import { describe, expect, it } from 'vitest'
import { deserializeOverride, getReturnPath, isOverrideEnabled, parseOverride, serializeOverride, TenancyConfigError } from '../../src/runtime/shared'

describe('isOverrideEnabled', () => {
  it('is on in development by default', () => {
    expect(isOverrideEnabled(undefined, true)).toBe(true)
    expect(isOverrideEnabled(true, true)).toBe(true)
  })

  it('is off when the option turns it off', () => {
    expect(isOverrideEnabled(false, true)).toBe(false)
  })

  it('is never on in a production build', () => {
    expect(isOverrideEnabled(undefined, false)).toBe(false)
    expect(isOverrideEnabled(true, false)).toBe(false)
  })

  it.each(['yes', 1, null, {}])('rejects %j', (value) => {
    expect(() => isOverrideEnabled(value, true)).toThrow(TenancyConfigError)
    expect(() => isOverrideEnabled(value, true)).toThrow(/"devOverride" must be true or false/)
  })
})

describe('parseOverride', () => {
  it('takes a host, normalised and without its port', () => {
    expect(parseOverride({ host: 'Acme.Example.com.:3000' })).toEqual({ host: 'acme.example.com' })
  })

  it('takes a tenant header value', () => {
    expect(parseOverride({ header: ' acme ' })).toEqual({ header: 'acme' })
  })

  it('takes both', () => {
    expect(parseOverride({ host: 'example.com', header: 'acme' })).toEqual({ host: 'example.com', header: 'acme' })
  })

  it('treats empty values as missing', () => {
    expect(parseOverride({ host: '', header: 'acme' })).toEqual({ header: 'acme' })
  })

  it.each([
    ['nothing', {}, /Give a "host", a "header" or both/],
    ['empty values', { host: '', header: '' }, /Give a "host", a "header" or both/],
    ['a host with a path', { host: 'acme.io/admin' }, /"host" must be a host name/],
    ['a host with credentials', { host: 'user@acme.io' }, /"host" must be a host name/],
    ['a URL', { host: 'https://acme.io' }, /"host" must be a host name/],
    ['a list of hosts', { host: 'acme.io,evil.com' }, /"host" must be a host name/],
    ['a repeated query parameter', { host: ['acme.io', 'evil.com'] }, /"host" must be a host name/],
    ['a header value with a space', { header: 'acme corp' }, /"header" must be a tenant id/],
    ['a header value with a line break', { header: 'acme\r\nx-evil: 1' }, /"header" must be a tenant id/],
    ['a header value that is too long', { header: 'a'.repeat(129) }, /"header" must be a tenant id/],
  ])('rejects %s', (_, input, message) => {
    const result = parseOverride(input)
    expect(typeof result).toBe('string')
    expect(result).toMatch(message)
  })

  it('rejects a header value when the header resolver is off', () => {
    expect(parseOverride({ header: 'acme' }, { header: false })).toMatch(/only by the "header" resolver/)
    expect(parseOverride({ host: 'acme.io' }, { header: false })).toEqual({ host: 'acme.io' })
  })
})

describe('the override cookie', () => {
  it('round-trips', () => {
    for (const override of [{ host: 'acme.io' }, { header: 'acme' }, { host: 'example.com', header: 'acme' }]) {
      const value = serializeOverride(override)
      expect(deserializeOverride(value)).toEqual(override)
    }
  })

  it.each([
    ['a missing cookie', undefined],
    ['an empty cookie', ''],
    ['no known field', 'tenant=acme'],
    ['a host that is not one', 'host=acme.io%2Fadmin'],
    ['a header value that is not a tenant id', 'header=a%20b'],
  ])('carries no override with %s', (_, value) => {
    expect(deserializeOverride(value)).toBeNull()
  })

  it('drops a value it does not know', () => {
    expect(deserializeOverride('host=acme.io&tenant=globex')).toEqual({ host: 'acme.io' })
  })
})

describe('getReturnPath', () => {
  it.each(['/', '/dashboard', '/acme/settings?tab=billing#plan'])('takes %j', (path) => {
    expect(getReturnPath(path)).toBe(path)
  })

  it.each([
    ['another origin', 'https://evil.com/'],
    ['a protocol-relative URL', '//evil.com'],
    ['a backslash after the slash', '/\\evil.com'],
    ['a tab that browsers drop', '/\t/evil.com'],
    ['a line break', '/\n/evil.com'],
    ['a relative path', 'dashboard'],
    ['a value that is not a string', ['/a', '/b']],
  ])('refuses %s', (_, value) => {
    expect(getReturnPath(value)).toBeNull()
  })
})
